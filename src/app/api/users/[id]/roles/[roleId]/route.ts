import { NextResponse } from "next/server";
import { removeUserRole } from "@/features/user-roles/service";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 사용자 권한 해제
 *
 * DELETE /api/users/{id}/roles/{roleId}
 *
 * - 로그인 인증 필요
 * - ADMIN 권한 필요
 */
export async function DELETE(
    _request: Request,
    context: {
        params: Promise<{ id: string; roleId: string }>;
    }
) {
    try {
        /**
         * 공통 로그인 인증 검사
         *
         * JWT 유효성 및 DB 사용자 활성 상태 확인
         * 인증 실패 시 HTTP 401 반환
         */
        const user = await getAuthenticatedUser();

        if (!user) {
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
         * ADMIN 권한이 없는 사용자는 권한 해제 불가
         * 권한 부족 시 HTTP 403 반환
         */
        const isAdmin = await hasRole(user.userId, "ADMIN");

        if (!isAdmin) {
            return NextResponse.json(
                {
                    success: false,
                    message: "해당 작업에 대한 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

        const { id, roleId } = await context.params;
        const userId = Number(id);
        const targetRoleId = Number(roleId);

        if (
            !Number.isInteger(userId) ||
            userId <= 0 ||
            !Number.isInteger(targetRoleId) ||
            targetRoleId <= 0
        ) {
            return NextResponse.json(
                { success: false, message: "올바르지 않은 사용자 또는 권한 ID입니다." },
                { status: 400 }
            );
        }

        await removeUserRole(userId, targetRoleId);

        return NextResponse.json({
            success: true,
            message: "권한이 해제되었습니다.",
        });
    } catch (error) {
        console.error("사용자 권한 해제 실패:", error);

        return NextResponse.json(
            { success: false, message: "권한 해제에 실패했습니다." },
            { status: 500 }
        );
    }
}