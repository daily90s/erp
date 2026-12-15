import { NextResponse } from "next/server";
import { resetUserPassword } from "@/features/account-management/service";
import { requireSystemManagement } from "@/lib/permissions/api-permission";
import { publishAuthInvalidatedEvent } from "@/lib/events/event-bus";

/**
 * 사용자 비밀번호 초기화 API
 *
 * PUT /api/admin/user-accounts/{id}/password-reset
 *
 * - ADMIN 또는 유효한 시스템 관리 담당자 접근 가능
 * - 요청자의 최신 인증 및 관리 권한 재검증
 * - ADMIN 계정 보호
 * - 본인 계정 초기화 방지
 * - 최초 로그인 비밀번호와 동일한 초기 비밀번호 적용
 * - 다음 로그인 시 비밀번호 강제 변경
 * - 기존 로그인 세션 무효화
 * - 기존 계정 활성 상태 및 잠금 상태 유지
 * - 수정자 사원 ID 및 수정 일시 기록
 */
export async function PUT(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {

        /**
         * 시스템 관리 접근 권한 검사
         */
        const auth = await requireSystemManagement();

        if (!auth.success) {
            return auth.response;
        }

        const authenticatedUser = auth.user;

        /**
         * 초기화 대상 사용자 ID 검증
         */
        const { id } = await params;

        const userId = Number(id);

        if (
            !/^[0-9]+$/.test(id) ||
            !Number.isSafeInteger(userId) ||
            userId <= 0 ||
            userId > 2147483647
        ) {
            return NextResponse.json(
                {
                    success: false,
                    code: "ACCOUNT_PASSWORD_RESET_INVALID_INPUT",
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
         * 요청 본문 사용 방지
         *
         * 초기 비밀번호는 서버에서 직접 생성하므로
         * 클라이언트에서 임의로 전달할 수 없습니다.
         */
        if (request.body !== null) {
            return NextResponse.json(
                {
                    success: false,
                    code: "ACCOUNT_PASSWORD_RESET_INVALID_INPUT",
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
         * 사용자 비밀번호 초기화 서비스 호출
         */
        const result = await resetUserPassword(
            userId,
            authenticatedUser.userId,
            authenticatedUser.authVersion
        );

        /**
         * 기존 로그인 세션 무효화 이벤트 발행
         *
         * DB 트랜잭션 완료 이후 발행합니다.
         * 이벤트 발행 실패는 이미 완료된 DB 변경에
         * 영향을 주지 않습니다.
         */
        try {

            await publishAuthInvalidatedEvent(
                result.userId,
                result.invalidatedAuthVersion
            );

        } catch (error) {

            console.error(
                "사용자 비밀번호 초기화 인증 무효화 이벤트 발행 실패:",
                error instanceof Error
                    ? error.name
                    : "UnknownError"
            );

        }

        /**
         * 초기화 성공 응답
         *
         * 비밀번호, 비밀번호 해시 및 내부 인증 버전은
         * 클라이언트에 반환하지 않습니다.
         */
        return NextResponse.json(
            {
                success: true,
                message: "비밀번호가 초기화되었습니다.",
            },
            {
                status: 200,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        const errorCode =
            error instanceof Error
                ? error.message
                : "";

        /**
         * 서비스 오류 코드별 HTTP 응답 정의
         */
        const errorResponses: Record<
            string,
            {
                status: number;
                message: string;
            }
        > = {
            ACCOUNT_PASSWORD_RESET_INVALID_INPUT: {
                status: 400,
                message: "유효하지 않은 비밀번호 초기화 요청입니다.",
            },

            ACCOUNT_PASSWORD_RESET_UNAUTHORIZED: {
                status: 401,
                message: "유효하지 않은 사용자 인증 정보입니다.",
            },

            ACCOUNT_PASSWORD_RESET_FORBIDDEN: {
                status: 403,
                message: "시스템 관리 권한이 필요합니다.",
            },

            ACCOUNT_PASSWORD_RESET_ADMIN_PROTECTED: {
                status: 403,
                message: "관리자 계정의 비밀번호는 관리자만 초기화할 수 있습니다.",
            },

            ACCOUNT_PASSWORD_RESET_SELF: {
                status: 403,
                message: "자신의 계정은 비밀번호를 초기화할 수 없습니다.",
            },

            ACCOUNT_PASSWORD_RESET_NOT_FOUND: {
                status: 404,
                message: "존재하지 않는 사용자입니다.",
            },

            ACCOUNT_PASSWORD_RESET_EMPLOYEE_INVALID: {
                status: 409,
                message: "사원 정보가 유효하지 않아 비밀번호를 초기화할 수 없습니다.",
            },
        };

        const errorResponse =
            Object.prototype.hasOwnProperty.call(
                errorResponses,
                errorCode
            )
                ? errorResponses[errorCode]
                : undefined;

        if (errorResponse) {

            return NextResponse.json(
                {
                    success: false,
                    code: errorCode,
                    message: errorResponse.message,
                },
                {
                    status: errorResponse.status,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );

        }

        /**
         * 인증 버전 최대 범위 초과 및 서버 내부 오류
         *
         * 내부 오류 정보는 클라이언트에 노출하지 않습니다.
         */
        console.error(
            "사용자 비밀번호 초기화 오류:",
            errorCode === "ACCOUNT_PASSWORD_RESET_AUTH_VERSION_LIMIT"
                ? errorCode
                : error instanceof Error
                    ? error.name
                    : "UnknownError"
        );

        return NextResponse.json(
            {
                success: false,
                code: "ACCOUNT_PASSWORD_RESET_INTERNAL_ERROR",
                message: "비밀번호 초기화 중 오류가 발생했습니다.",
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