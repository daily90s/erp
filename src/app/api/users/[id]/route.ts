import { NextResponse } from "next/server";
import { updateUser } from "@/features/users/service";
import { requirePermission } from "@/lib/api-permission";
import { publishPermissionChangedEvent } from "@/lib/events";

/**
 * 사용자 수정 API
 *
 * PUT /api/users/{id}
 *
 * - 로그인 ID 변경 불가
 * - 계정 활성화 / 비활성화
 * - 비밀번호 및 권한은 별도 관리
 * - 로그인 인증 및 사용자 수정 권한 필요
 * - 자기 계정 비활성화 금지
 * - 일반 권한 보유자의 ADMIN 계정 수정 금지
 * - 마지막 활성 ADMIN 계정 비활성화 금지
 * - 실제 계정 상태 변경 여부 확인
 * - 트랜잭션 완료 이후 실시간 권한 변경 이벤트 발행
 * - 수정 대상 사용자 인증 및 권한 정보 갱신
 * - 기존 API 응답 구조 유지
 */
export async function PUT(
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
         * - 서비스에서 요청자 계정 활성 상태 재검증
         * - 서비스에서 자기 계정 비활성화 방지
         * - 일반 권한 보유자의 ADMIN 계정 수정 방지
         * - 마지막 활성 ADMIN 계정 보호
         * - 실제 계정 상태 변경 여부 확인
         * - 수정된 사용자 정보 및 상태 변경 여부 반환
         *
         * Service 내부에서 공통 DB Lock을 사용하여
         * 관리자 계정 보호 검사 및 계정 상태 변경을
         * 하나의 트랜잭션으로 처리합니다.
         *
         * 기존 계정 상태와 요청받은 계정 상태가
         * 동일한 경우에는 DB UPDATE를 수행하지 않습니다.
         *
         * 트랜잭션이 정상적으로 완료된 이후
         * 사용자 정보와 실제 상태 변경 여부를 반환합니다.
         *
         * 구조 분해 할당을 사용하여
         * 클라이언트 응답에 필요한 사용자 정보와
         * 실시간 이벤트 발행에 필요한 상태 변경 여부를
         * 각각 분리합니다.
         */
        const {
            user,
            isStatusChanged,
        } = await updateUser(
            userId,
            is_active,
            authenticatedUser.userId
        );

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
         * 모든 SSE 연결에 이벤트가 전달됩니다.
         *
         * 이벤트를 수신한 사용자는 AuthProvider를 통해
         * 현재 사용자 정보 및 유효 권한을 다시 조회합니다.
         *
         * 비활성화된 계정은 서버 인증 검사에서
         * HTTP 401 응답을 반환하며,
         * AuthProvider는 사용자 정보를 초기화하고
         * 로그인 화면으로 이동합니다.
         *
         * 별도의 계정 비활성화 전용 이벤트를 추가하지 않고
         * 기존 공통 권한 변경 이벤트를 재사용합니다.
         *
         * DB 트랜잭션 완료 이후 이벤트를 발행하여
         * 롤백된 계정 상태 변경 정보가 사용자에게
         * 전달되는 것을 방지합니다.
         *
         * Redis 이벤트 발행 실패는 공통 이벤트
         * 발행 함수 내부에서 처리하므로
         * 정상적으로 완료된 DB 수정 결과에는
         * 영향을 주지 않습니다.
         *
         * 이벤트를 수신하지 못한 경우에도
         * 기존 서버 인증 및 권한 검사를 통해
         * 비활성화된 계정의 업무 API 접근을 차단합니다.
         */
        if (isStatusChanged) {
            await publishPermissionChangedEvent({
                scope: "USERS",
                userIds: [userId],
            });
        }

        /**
         * 사용자 수정 결과 반환
         *
         * isStatusChanged는 실시간 이벤트 발행 여부를
         * 판단하기 위한 서버 내부 정보입니다.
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
         * 기타 사용자 수정 오류 처리
         */
        console.error("사용자 수정 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "사용자 수정 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}