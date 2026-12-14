import { NextResponse } from "next/server";
import { getUserRoleUsers } from "@/features/user-roles/service";
import { requirePermission } from "@/lib/permissions/api-permission";

/**
 * 사용자 권한 관리 대상 사용자 목록 조회
 *
 * GET /api/user-roles/users
 *
 * - 로그인 인증 필요
 * - SYS_PERMISSION_USER_READ 권한 필요
 * - 기존 SYS_USER_READ 권한과 독립적으로 동작
 */
export async function GET() {
    try {
        // 사용자 권한 관리 조회 권한 검사
        const auth = await requirePermission(
            "SYS_PERMISSION_USER_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        // 사용자 목록 조회
        const users = await getUserRoleUsers();

        return NextResponse.json({
            success: true,
            data: users,
        });

    } catch (error) {
        console.error(
            "사용자 권한 관리 대상 목록 조회 실패:",
            error
        );

        return NextResponse.json(
            {
                success: false,
                message: "사용자 목록 조회에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}