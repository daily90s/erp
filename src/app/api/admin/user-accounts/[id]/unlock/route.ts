import { NextResponse } from "next/server";
import { unlockUserAccount } from "@/features/account-management/service";
import { requireSystemManagement } from "@/lib/permissions/api-permission";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 관리자 전용 계정 잠금 해제 API
 *
 * PUT /api/admin/user-accounts/{id}/unlock
 *
 * - 관리자 전용 계정 관리 화면에서 사용
 * - ADMIN 또는 유효한 시스템 관리 담당자 접근 가능
 * - 일반 사용자 수정 권한과 별도로 관리
 * - 시스템 관리 담당자의 ADMIN 계정 잠금 해제 방지
 * - 활성 및 비활성 계정의 잠금 해제 허용
 * - 유효한 관리 권한을 보유한 경우 본인 계정 잠금 해제 허용
 * - 이미 잠금 해제되었거나 잠금 시간이 만료된 계정 처리 방지
 * - 로그인 실패 횟수 및 잠금 관련 정보 초기화
 * - 마지막 로그인 실패 일시 유지
 * - 기존 계정 활성 상태 및 인증 버전 유지
 * - 기존 로그인 세션 유지
 * - 수정자 사원 ID 및 수정일시 기록
 *
 * 실제 계정 잠금 해제는 unlockUserAccount 서비스를 사용합니다.
 *
 * 계정 잠금 해제는 기존 로그인 세션 및 유효 권한에
 * 영향을 주지 않으므로 Redis Pub/Sub 이벤트와
 * 인증 무효화 이벤트를 발행하지 않습니다.
 */
async function handlePUT(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {

        /**
         * 관리자 전용 접근 권한 검사
         *
         * - 로그인 사용자 인증 확인
         * - 시스템 관리 접근 권한 확인
         * - 일반 사용자 수정 권한만으로 접근 불가
         *
         * 인증 실패: 401 Unauthorized
         * 관리 권한 없음: 403 Forbidden
         */
        const auth = await requireSystemManagement();

        if (!auth.success) {
            return auth.response;
        }

        const authenticatedUser = auth.user;

        /**
         * URL 경로에서 잠금 해제 대상 사용자 ID 추출
         */
        const { id } = await params;

        const userId = Number(id);

        /**
         * 사용자 ID 유효성 검사
         *
         * - 숫자로 구성된 사용자 ID만 허용
         * - 양의 정수만 허용
         * - MySQL signed INT 최대 범위 초과 방지
         */
        if (
            !/^[0-9]+$/.test(id) ||
            !Number.isSafeInteger(userId) ||
            userId <= 0 ||
            userId > 2147483647
        ) {
            return NextResponse.json(
                {
                    success: false,
                    code: "ACCOUNT_UNLOCK_INVALID_INPUT",
                    message: "유효하지 않은 사용자 ID입니다.",
                },
                {
                    status: 400,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 요청 본문 검사
         *
         * 계정 잠금 해제 API는 URL의 사용자 ID만 사용하며
         * 별도의 요청 본문을 사용하지 않습니다.
         *
         * 클라이언트에서 로그인 실패 횟수, 잠금 상태,
         * 잠금 만료 일시 및 인증 버전 등을 임의로
         * 전달하여 변경하지 못하도록 처리합니다.
         */
        if (request.body !== null) {
            return NextResponse.json(
                {
                    success: false,
                    code: "ACCOUNT_UNLOCK_INVALID_INPUT",
                    message: "요청 본문은 사용할 수 없습니다.",
                },
                {
                    status: 400,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 사용자 계정 잠금 해제
         *
         * - 잠금 해제 대상 사용자 ID 전달
         * - 인증된 요청자 사용자 ID 전달
         * - 인증된 요청자의 인증 버전 전달
         *
         * Service에서는 공통 DB Lock 획득 이후
         * 요청자의 최신 인증 정보 및 시스템 관리 권한을
         * 다시 검증합니다.
         *
         * 대상 사용자의 ADMIN 보호 여부 및
         * 현재 유효한 잠금 상태도 함께 검사합니다.
         *
         * 실제 잠금 정보 초기화와 감사 컬럼 기록은
         * 동일한 DB 트랜잭션에서 처리합니다.
         */
        const result = await unlockUserAccount(
            userId,
            authenticatedUser.userId,
            authenticatedUser.authVersion
        );

        /**
         * 계정 잠금 해제 성공 응답
         *
         * DB 트랜잭션이 정상적으로 완료된 경우에만
         * 성공 응답을 반환합니다.
         *
         * 계정 잠금 해제는 사용자 권한 및 인증 버전을
         * 변경하지 않으므로 실시간 이벤트를 발행하지 않습니다.
         *
         * 계정 관리 화면에서는 성공 응답을 받은 이후
         * 사용자 목록을 다시 조회하여 최신 상태를 반영합니다.
         */
        return NextResponse.json(
            {
                success: true,
                message: "계정 잠금이 해제되었습니다.",
                data: result,
            },
            {
                status: 200,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        /**
         * Service 오류 코드 확인
         *
         * Service에서 정의한 오류 코드에 따라
         * HTTP 상태 코드 및 사용자 안내 메시지를 반환합니다.
         *
         * 정의되지 않은 내부 오류 정보는
         * 클라이언트에 직접 노출하지 않습니다.
         */
        const errorCode =
            error instanceof Error
                ? error.message
                : "";

        /**
         * 잘못된 요청 정보
         *
         * 사용자 ID 또는 인증 버전이
         * 허용된 범위를 벗어난 경우
         */
        if (errorCode === "ACCOUNT_UNLOCK_INVALID_INPUT") {
            return NextResponse.json(
                {
                    success: false,
                    code: errorCode,
                    message: "유효하지 않은 계정 잠금 해제 요청입니다.",
                },
                {
                    status: 400,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 요청자 인증 정보 불일치
         *
         * - 요청자 계정이 존재하지 않는 경우
         * - 요청자 계정이 비활성화된 경우
         * - 비밀번호 변경이 필요한 경우
         * - 요청자의 인증 버전이 변경된 경우
         */
        if (errorCode === "ACCOUNT_UNLOCK_UNAUTHORIZED") {
            return NextResponse.json(
                {
                    success: false,
                    code: errorCode,
                    message: "유효하지 않은 사용자 인증 정보입니다.",
                },
                {
                    status: 401,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 시스템 관리 접근 권한 없음
         *
         * API 인증 이후 요청자의 관리 권한이
         * 변경되거나 해제된 경우도 포함합니다.
         */
        if (errorCode === "ACCOUNT_UNLOCK_FORBIDDEN") {
            return NextResponse.json(
                {
                    success: false,
                    code: errorCode,
                    message: "시스템 관리 권한이 필요합니다.",
                },
                {
                    status: 403,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * ADMIN 계정 보호 정책 위반
         *
         * 활성 ADMIN 권한 보유자가 아닌 사용자는
         * 보호 대상 ADMIN 계정의 잠금을 해제할 수 없습니다.
         *
         * 대상 ADMIN 역할의 사용 여부와 관계없이
         * 동일한 보호 정책을 적용합니다.
         */
        if (errorCode === "ACCOUNT_UNLOCK_ADMIN_PROTECTED") {
            return NextResponse.json(
                {
                    success: false,
                    code: errorCode,
                    message: "관리자 계정은 관리자만 잠금 해제할 수 있습니다.",
                },
                {
                    status: 403,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 잠금 해제 대상 사용자 없음
         */
        if (errorCode === "ACCOUNT_UNLOCK_NOT_FOUND") {
            return NextResponse.json(
                {
                    success: false,
                    code: errorCode,
                    message: "존재하지 않는 사용자입니다.",
                },
                {
                    status: 404,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 현재 잠금 상태 불일치
         *
         * - 이미 잠금이 해제된 계정
         * - 잠금 상태가 아닌 계정
         * - 일시적 잠금 시간이 만료된 계정
         *
         * 다른 관리자가 먼저 잠금을 해제하거나
         * 비밀번호 변경 및 재설정으로 잠금이 해제된 경우도
         * 동일한 오류로 처리합니다.
         *
         * 클라이언트에서는 사용자 목록을 다시 조회하여
         * 최신 계정 상태를 확인할 수 있습니다.
         */
        if (errorCode === "ACCOUNT_UNLOCK_NOT_LOCKED") {
            return NextResponse.json(
                {
                    success: false,
                    code: errorCode,
                    message: "현재 잠금 상태인 계정이 아닙니다.",
                },
                {
                    status: 409,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 예상하지 못한 서버 내부 오류
         *
         * DB 연결 오류, 트랜잭션 오류 등
         * 정의되지 않은 예외를 처리합니다.
         *
         * 내부 DB 정보 및 상세 오류 내용은
         * 클라이언트에 노출하지 않습니다.
         */
        logger.error("관리자 계정 잠금 해제 오류", error, { module: "ADMIN" });

        return NextResponse.json(
            {
                success: false,
                code: "ACCOUNT_UNLOCK_INTERNAL_ERROR",
                message: "계정 잠금 해제 중 오류가 발생했습니다.",
            },
            {
                status: 500,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const PUT = withRequestLogging(
    "PUT",
    "/api/admin/user-accounts/[id]/unlock",
    handlePUT
);
