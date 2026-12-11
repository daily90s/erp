import { NextResponse } from "next/server";
import { updateUser } from "@/features/users/service";
import { requirePermission } from "@/lib/api-permission";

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
         */
        const user = await updateUser(
            userId,
            is_active,
            authenticatedUser.userId
        );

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
         * 사용자 계정 보호 정책 위반
         *
         * - 자기 계정 비활성화 방지
         * - 일반 권한 보유자의 ADMIN 계정 수정 방지
         * - 마지막 활성 ADMIN 계정 비활성화 방지
         */
        if (
            error instanceof Error &&
            (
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