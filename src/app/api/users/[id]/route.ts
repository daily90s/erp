import { NextResponse } from "next/server";
import { logger } from "@/lib/logging/logger";
import { withRequestLogging } from "@/lib/logging/request-logger";
import { updateUser } from "@/features/users/service";
import { requirePermission } from "@/lib/permissions/api-permission";
import {
    publishPermissionChangedEvent,
    publishAuthInvalidatedEvent,
} from "@/lib/events/event-bus";

/**
 * 사용자 수정 API
 *
 * PUT /api/users/{id}
 *
 * - 로그인 ID 변경 불가
 * - 계정 활성화 / 비활성화
 * - 비밀번호 및 권한은 별도 관리
 * - 로그인 인증 및 사용자 수정 권한 필요
 * - 기존 사용자 관리 유형으로 계정 상태 변경
 * - 요청자 계정 활성 상태 및 비밀번호 변경 필요 상태 재검증
 * - 요청자의 최신 사용자 수정 권한 재검증
 * - 자기 계정 비활성화 금지
 * - 일반 권한 보유자의 ADMIN 계정 수정 금지
 * - 마지막 활성 ADMIN 계정 비활성화 금지
 * - 실제 계정 상태 변경 여부 확인
 * - 계정 비활성화 시 기존 사용자 인증 버전 증가
 * - 동시 계정 상태 및 인증 정보 변경 충돌 처리
 * - 트랜잭션 완료 이후 실시간 인증 무효화 이벤트 발행
 * - 트랜잭션 완료 이후 실시간 권한 변경 이벤트 발행
 * - 수정 대상 사용자 인증 및 권한 정보 갱신
 * - 기존 API 응답 구조 유지
 */
async function handlePUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 사용자 수정 권한 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. SYS_USER_UPDATE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("SYS_USER_UPDATE");

        if (!auth.success) {
            return auth.response;
        }

        // 인증된 사용자 정보
        const authenticatedUser = auth.user;

        const { id } = await context.params;
        const userId = Number(id);

        // 사용자 ID 검증
        if (!Number.isInteger(userId) || userId <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바른 사용자 ID가 아닙니다.",
                },
                { status: 400 }
            );
        }

        const body = await request.json().catch(() => null);

        /**
         * 로그인 ID 변경 요청 차단
         *
         * 최초 등록 이후 로그인 ID는 변경할 수 없음
         */
        if (
            body !== null &&
            typeof body === "object" &&
            Object.hasOwn(body, "login_id")
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "등록된 로그인 ID는 변경할 수 없습니다.",
                },
                { status: 400 }
            );
        }

        const is_active = body?.is_active;

        // 계정 활성화 여부 검증
        if (typeof is_active !== "boolean") {
            return NextResponse.json(
                {
                    success: false,
                    message: "계정 활성화 여부를 확인해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 자기 계정 비활성화 방지
         *
         * 사용자 수정 권한을 가진 모든 사용자에게 적용
         */
        if (
            userId === authenticatedUser.userId &&
            is_active === false
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "자신의 계정은 비활성화할 수 없습니다.",
                },
                { status: 403 }
            );
        }

        /**
         * 사용자 계정 활성화 여부 수정
         *
         * - 인증된 요청자의 사용자 ID 전달
         * - 기존 사용자 관리 유형 USER_MANAGEMENT 전달
         * - 서비스에서 요청자 계정 활성 상태 재검증
         * - 서비스에서 비밀번호 변경 필요 상태 재검증
         * - 서비스에서 최신 SYS_USER_UPDATE 권한 재검증
         * - 서비스에서 자기 계정 비활성화 방지
         * - 일반 권한 보유자의 ADMIN 계정 수정 방지
         * - 마지막 활성 ADMIN 계정 보호
         * - 실제 계정 상태 변경 여부 확인
         * - 계정 비활성화 시 인증 버전 증가
         * - 조건부 UPDATE를 통한 동시 변경 충돌 방지
         * - 수정자 사원 ID 및 수정일시 기록
         * - 수정된 사용자 정보 및 상태 변경 여부 반환
         * - 인증 무효화 이벤트 발행용 인증 버전 반환
         *
         * 기존 사용자 관리 API에서는 USER_MANAGEMENT
         * 유형을 명시적으로 전달하여 기존 사용자 수정
         * 권한 검사 정책을 적용합니다.
         *
         * 관리 유형은 클라이언트 요청에서 전달받지 않고
         * 서버 API에서 직접 지정합니다.
         *
         * Service 내부에서 공통 DB Lock을 사용하여
         * 관리자 계정 보호 검사 및 계정 상태 변경을
         * 하나의 트랜잭션으로 처리합니다.
         *
         * 계정 비활성화 시 계정 상태 변경과 인증 버전
         * 증가를 하나의 UPDATE 문에서 처리합니다.
         *
         * 기존 계정 상태와 요청받은 계정 상태가
         * 동일한 경우에는 DB UPDATE를 수행하지 않습니다.
         *
         * 트랜잭션이 정상적으로 완료된 이후
         * 사용자 정보와 실제 상태 변경 여부 및
         * 인증 무효화 이벤트 발행용 인증 버전을 반환합니다.
         *
         * 구조 분해 할당을 사용하여
         * 클라이언트 응답에 필요한 사용자 정보와
         * 실시간 이벤트 발행에 필요한 서버 내부 정보를
         * 각각 분리합니다.
         */
        const {
            user,
            isStatusChanged,
            invalidatedAuthVersion,
        } = await updateUser(
            userId,
            is_active,
            authenticatedUser.userId,
            "USER_MANAGEMENT"
        );

        /**
         * 실시간 인증 무효화 이벤트 발행
         *
         * 계정 활성 상태가 true에서 false로 변경되어
         * 사용자 인증 버전이 증가한 경우에만
         * 기존 로그인 세션 무효화 이벤트를 발행합니다.
         *
         * - 계정 비활성화: 인증 무효화 이벤트 발행
         * - 계정 활성화: 인증 무효화 이벤트 발행 생략
         * - 동일한 계정 상태: 이벤트 발행 생략
         *
         * 인증 무효화 이벤트는 요청을 수행한 관리자가 아닌
         * 계정 상태가 변경된 사용자를 대상으로 발행합니다.
         *
         * 기존 비밀번호 변경 및 재설정 기능에서 사용하는
         * 공통 AUTH_INVALIDATED 이벤트를 재사용합니다.
         *
         * 서비스에서 반환한 새로운 인증 버전을 전달하여
         * 이전 인증 버전으로 로그인한 세션을 무효화합니다.
         *
         * 해당 사용자가 여러 브라우저 또는 탭에서
         * 로그인 중인 경우 기존 인증 버전으로 연결된
         * 로그인 세션에 인증 무효화 처리가 적용됩니다.
         *
         * DB 트랜잭션 완료 이후 이벤트를 발행하여
         * 롤백된 인증 버전 변경 정보가 사용자에게
         * 전달되는 것을 방지합니다.
         *
         * 이벤트 발행 실패가 정상적으로 완료된
         * DB 수정 결과에 영향을 주지 않도록
         * 별도의 예외 처리를 적용합니다.
         *
         * 이벤트 발행에 실패하더라도 이후 권한 변경
         * 이벤트 발행은 별도로 수행합니다.
         *
         * 이벤트를 수신하지 못한 경우에도
         * 서버의 계정 활성 상태 및 인증 버전 검사를 통해
         * 기존 JWT를 사용한 업무 API 접근을 차단합니다.
         *
         * 이후 계정이 다시 활성화되더라도
         * 이전 인증 버전으로 발급된 JWT는
         * 유효한 인증으로 처리하지 않습니다.
         */
        if (invalidatedAuthVersion !== null) {
            try {
                await publishAuthInvalidatedEvent(
                    userId,
                    invalidatedAuthVersion
                );
            } catch (error) {
                logger.error(
                    "사용자 계정 상태 변경 인증 무효화 이벤트 발행 실패:",
                    error,
                    { module: "USERS" }
                );
            }
        }

        /**
         * 실시간 권한 변경 이벤트 발행
         *
         * 실제 계정 활성 상태가 변경된 경우에만
         * Redis Pub/Sub 이벤트를 발행합니다.
         *
         * - 계정 활성화: false → true
         * - 계정 비활성화: true → false
         * - 동일한 계정 상태: 이벤트 발행 생략
         *
         * 사용자 계정 상태 변경은 수정 대상 사용자에게만
         * 영향을 주므로 전체 사용자가 아닌
         * 해당 사용자 ID를 대상으로 이벤트를 발행합니다.
         *
         * 이벤트 수신 대상은 요청을 수행한 관리자가 아닌
         * 계정 상태가 변경된 사용자입니다.
         *
         * 해당 사용자가 여러 브라우저 또는 탭에서
         * 로그인 중인 경우 동일한 사용자 ID에 연결된
         * SSE 연결을 대상으로 이벤트가 발행됩니다.
         *
         * 이벤트를 수신한 사용자는 AuthProvider를 통해
         * 현재 사용자 정보 및 유효 권한을 다시 조회합니다.
         *
         * 비활성화된 계정은 서버 인증 검사에서
         * HTTP 401 응답을 반환하며,
         * AuthProvider는 사용자 정보를 초기화하고
         * 로그인 화면으로 이동합니다.
         *
         * 계정 비활성화 시에는 기존 공통 권한 변경
         * 이벤트와 인증 무효화 이벤트를 함께 활용합니다.
         *
         * DB 트랜잭션 완료 이후 이벤트를 발행하여
         * 롤백된 계정 상태 변경 정보가 사용자에게
         * 전달되는 것을 방지합니다.
         *
         * 공통 이벤트 발행 함수 내부의 예외 처리와 별도로
         * API에서도 이벤트 발행 오류를 처리합니다.
         *
         * 인증 무효화 이벤트와 권한 변경 이벤트는
         * 각각 독립적으로 예외 처리하여
         * 한 이벤트의 발행 실패가 다른 이벤트의
         * 발행 시도를 중단시키지 않도록 합니다.
         *
         * Redis 이벤트 발행 실패는 정상적으로 완료된
         * DB 수정 결과에 영향을 주지 않습니다.
         *
         * 이벤트를 수신하지 못한 경우에도
         * 기존 서버 인증 및 권한 검사를 통해
         * 비활성화된 계정의 업무 API 접근을 차단합니다.
         */
        if (isStatusChanged) {
            try {
                await publishPermissionChangedEvent({
                    scope: "USERS",
                    userIds: [userId],
                });
            } catch (error) {
                logger.error(
                    "사용자 계정 상태 변경 권한 변경 이벤트 발행 실패:",
                    error,
                    { module: "USERS" }
                );
            }
        }

        /**
         * 사용자 수정 결과 반환
         *
         * isStatusChanged 및 invalidatedAuthVersion은
         * 실시간 이벤트 발행 여부를 판단하기 위한
         * 서버 내부 정보입니다.
         *
         * 인증 버전 및 이벤트 발행용 내부 정보는
         * 클라이언트 응답에 포함하지 않습니다.
         *
         * 기존 클라이언트와의 호환성을 위해
         * 수정된 사용자 정보만 data에 반환합니다.
         *
         * 기존 성공 메시지 및 API 응답 구조를
         * 그대로 유지합니다.
         */
        return NextResponse.json({
            success: true,
            message: "사용자 정보가 수정되었습니다.",
            data: user,
        });

    } catch (error) {
        /**
         * 요청자 계정 유효성 재검증 실패
         *
         * - 존재하지 않는 요청자 계정
         * - 비활성화된 요청자 계정
         * - 비밀번호 변경이 필요한 요청자 계정
         */
        if (
            error instanceof Error &&
            error.message === "유효하지 않은 사용자 계정입니다."
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: error.message,
                },
                { status: 401 }
            );
        }

        /**
         * 존재하지 않는 사용자 처리
         */
        if (
            (
                error instanceof Error &&
                error.message === "존재하지 않는 사용자입니다."
            ) ||
            (
                typeof error === "object" &&
                error !== null &&
                "code" in error &&
                error.code === "P2025"
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "존재하지 않는 사용자입니다.",
                },
                { status: 404 }
            );
        }

        /**
         * 사용자 수정 권한 및 계정 보호 정책 위반
         *
         * - 트랜잭션 내부 사용자 수정 권한 재검증 실패
         * - 자기 계정 비활성화 방지
         * - 일반 권한 보유자의 ADMIN 계정 수정 방지
         * - 마지막 활성 ADMIN 계정 비활성화 방지
         *
         * API 권한 검사 이후 요청자의 권한이
         * 변경되거나 해제된 경우에도
         * HTTP 403 응답을 반환합니다.
         */
        if (
            error instanceof Error &&
            (
                error.message ===
                "사용자 수정 권한이 없습니다." ||
                error.message ===
                "자신의 계정은 비활성화할 수 없습니다." ||
                error.message ===
                "관리자 계정은 관리자만 수정할 수 있습니다." ||
                error.message ===
                "마지막 관리자 계정은 비활성화할 수 없습니다."
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: error.message,
                },
                { status: 403 }
            );
        }

        /**
         * 사용자 계정 상태 변경 충돌 처리
         *
         * 대상 사용자 조회 이후 다른 요청에 의해
         * 계정 상태 또는 인증 정보가 변경된 경우입니다.
         *
         * - 동시 계정 상태 변경
         * - 비밀번호 변경 또는 재설정
         * - 사용자 인증 버전 변경
         * - 대상 사용자 삭제
         *
         * 조건부 UPDATE가 실패한 경우
         * 서비스에서 트랜잭션을 롤백합니다.
         *
         * 클라이언트에는 HTTP 409 응답을 반환하여
         * 최신 사용자 정보를 확인한 후
         * 다시 요청할 수 있도록 안내합니다.
         */
        if (
            error instanceof Error &&
            error.message === "ACCOUNT_STATUS_CONFLICT"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "사용자 정보가 변경되었습니다. 최신 정보를 확인한 후 다시 시도해 주세요.",
                },
                { status: 409 }
            );
        }

        /**
         * 사용자 인증 버전 최대 범위 초과 처리
         *
         * MySQL signed INT 최대값에 도달하여
         * 인증 버전을 증가시킬 수 없는 경우입니다.
         *
         * 인증 버전을 임의로 초기화하지 않으며,
         * 계정 상태 변경 작업을 중단합니다.
         *
         * 내부 인증 버전 및 오류 코드는
         * 클라이언트 응답에 노출하지 않습니다.
         */
        if (
            error instanceof Error &&
            error.message ===
            "ACCOUNT_STATUS_AUTH_VERSION_LIMIT"
        ) {
            logger.error(
                "사용자 계정 상태 변경 인증 버전 최대값 도달:",
                error,
                { module: "USERS" }
            );

            return NextResponse.json(
                {
                    success: false,
                    message: "사용자 수정 중 오류가 발생했습니다.",
                },
                { status: 500 }
            );
        }

        /**
         * 기타 사용자 수정 오류 처리
         */
        logger.error(
            "사용자 수정 실패:",
            error,
            { module: "USERS" }
        );

        return NextResponse.json(
            {
                success: false,
                message: "사용자 수정 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const PUT = withRequestLogging(
    "PUT",
    "/api/users/[id]",
    handlePUT
);
