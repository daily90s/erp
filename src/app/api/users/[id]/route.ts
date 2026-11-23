import { NextResponse } from "next/server";
import { updateUser } from "@/features/users/service";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 사용자 수정 API
 *
 * PUT /api/users/{id}
 *
 * - 로그인 ID 수정
 * - 계정 활성화 / 비활성화
 * - 비밀번호 및 권한은 별도 관리
 * - 로그인 인증 및 ADMIN 권한 필요
 */
export async function PUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 로그인 인증 검사
         *
         * JWT 유효성 및 DB 사용자 활성 상태 확인
         * 인증 실패 시 HTTP 401 반환
         */
        const authenticatedUser = await getAuthenticatedUser();

        if (!authenticatedUser) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 관리자 권한 검사
         *
         * ADMIN 권한이 없는 사용자는 사용자 수정 불가
         * 권한 부족 시 HTTP 403 반환
         */
        const isAdmin = await hasRole(authenticatedUser.userId, "ADMIN");

        if (!isAdmin) {
            return NextResponse.json(
                {
                    success: false,
                    message: "해당 작업에 대한 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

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

        const body = await request.json();
        const { login_id, is_active } = body;

        // 입력값 검증
        if (
            typeof login_id !== "string" ||
            !login_id.trim() ||
            typeof is_active !== "boolean"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인 ID와 활성화 여부를 확인해 주세요.",
                },
                { status: 400 }
            );
        }

        const user = await updateUser(
            userId,
            login_id.trim(),
            is_active
        );

        return NextResponse.json({
            success: true,
            message: "사용자 정보가 수정되었습니다.",
            data: user,
        });
    } catch (error) {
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