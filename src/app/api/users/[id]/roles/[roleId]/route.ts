import { NextResponse } from "next/server";
import { removeUserRole } from "@/features/user-roles/service";

/**
 * 사용자 권한 해제
 *
 * DELETE /api/users/{id}/roles/{roleId}
 */
export async function DELETE(
    _request: Request,
    context: {
        params: Promise<{ id: string; roleId: string }>;
    }
) {
    try {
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