import { NextResponse } from "next/server";
import { assignUserRole } from "@/features/user-roles/service";

/**
 * 사용자 권한 부여
 *
 * POST /api/users/{id}/roles
 */
export async function POST(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const userId = Number(id);
        const body = await request.json();
        const roleId = Number(body.role_id);

        if (
            !Number.isInteger(userId) ||
            userId <= 0 ||
            !Number.isInteger(roleId) ||
            roleId <= 0
        ) {
            return NextResponse.json(
                { success: false, message: "올바르지 않은 사용자 또는 권한 ID입니다." },
                { status: 400 }
            );
        }

        const result = await assignUserRole(userId, roleId);

        return NextResponse.json(
            { success: true, data: result },
            { status: 201 }
        );
    } catch (error) {
        console.error("사용자 권한 부여 실패:", error);

        return NextResponse.json(
            { success: false, message: "권한 부여에 실패했습니다." },
            { status: 500 }
        );
    }
}