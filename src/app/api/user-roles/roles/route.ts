import { NextResponse } from "next/server";
import { getAssignableRoles } from "@/features/roles/service";
import { requirePermission } from "@/lib/permissions/api-permission";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 사용자에게 부여 가능한 권한 목록 조회
 * GET /api/user-roles/roles
 *
 * - 로그인 인증 필요
 * - SYS_PERMISSION_USER_READ 권한 필요
 * - 기존 SYS_PERMISSION_BUSINESS_READ 권한과 독립적으로 동작
 * - 기본 USER 권한 제외
 * - 비활성 권한 제외
 * - ADMIN 권한은 관리자에게만 제공
 */
async function handleGET() {
    try {
        // 사용자 권한 관리 조회 권한 검사
        const auth = await requirePermission(
            "SYS_PERMISSION_USER_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        // 요청자의 ADMIN 권한 보유 여부 확인
        const isAdmin =
            auth.effectivePermissions.roles.includes("ADMIN");

        // 부여 가능한 권한 목록 조회
        const roles = await getAssignableRoles(isAdmin);

        return NextResponse.json({
            success: true,
            data: roles,
        });

    } catch (error) {
        logger.error("부여 가능 권한 목록 조회 실패", error, { module: "USER_ROLES" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 목록 조회에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/user-roles/roles",
    handleGET
);
