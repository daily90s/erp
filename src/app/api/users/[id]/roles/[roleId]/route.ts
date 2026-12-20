import { NextResponse } from "next/server";
import { removeUserRole } from "@/features/user-roles/service";
import { requirePermission } from "@/lib/permissions/api-permission";
import { publishPermissionChangedEvent } from "@/lib/events/event-bus";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 사용자 권한 해제
 * DELETE /api/users/{id}/roles/{roleId}
 *
 * - 로그인 인증 필요
 * - 사용자 권한 해제 권한 필요
 * - ADMIN 권한 해제 및 ADMIN 대상 변경은 서비스에서 별도 검증
 * - 기본 USER 권한 해제 금지
 * - 자신의 ADMIN 권한 해제 금지
 * - 마지막 활성 ADMIN 권한 해제 금지
 * - 권한 해제 완료 후 실시간 권한 변경 이벤트 발행
 */
async function handleDELETE(
    _request: Request,
    context: {
        params: Promise<{ id: string; roleId: string }>;
    }
) {
    try {
        /**
         * 공통 인증 및 사용자 권한 해제 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. SYS_PERMISSION_USER_REMOVE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("SYS_PERMISSION_USER_REMOVE");

        if (!auth.success) {
            return auth.response;
        }

        // 사용자 권한 관리 조회 권한 확인
        if (!auth.effectivePermissions.permissions.includes("SYS_PERMISSION_USER_READ")) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사용자 권한 조회 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

        const { id, roleId } = await context.params;
        const userId = Number(id);
        const targetRoleId = Number(roleId);

        /**
         * 사용자 및 권한 ID 검증
         */
        if (
            !Number.isInteger(userId) ||
            userId <= 0 ||
            !Number.isInteger(targetRoleId) ||
            targetRoleId <= 0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사용자 또는 권한 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 사용자 권한 해제
         *
         * 인증된 요청자의 사용자 ID를 함께 전달
         *
         * - 기본 USER 권한 해제 방지
         * - 자신의 ADMIN 권한 해제 방지
         * - 마지막 활성 ADMIN 권한 해제 방지
         */
        await removeUserRole(
            userId,
            targetRoleId,
            auth.user.userId
        );

        /**
         * 실시간 권한 변경 이벤트 발행
         *
         * 권한 해제 트랜잭션이 정상적으로 완료된 이후
         * 권한이 해제된 사용자에게 이벤트를 전달합니다.
         *
         * Redis 이벤트 발행 실패는
         * DB 저장 결과에 영향을 주지 않습니다.
         */
        await publishPermissionChangedEvent({
            scope: "USERS",
            userIds: [userId],
        });

        return NextResponse.json({
            success: true,
            message: "권한이 해제되었습니다.",
        });
    } catch (error) {
        /**
         * Prisma 삭제 대상 데이터 존재 여부 검사
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2025"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "부여되지 않은 권한입니다.",
                },
                { status: 404 }
            );
        }

        /**
         * 사용자 권한 해제 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case "ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "USER_ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "부여되지 않은 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "DEFAULT_ROLE_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "기본 USER 권한은 해제할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "CANNOT_REMOVE_OWN_ADMIN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "자신의 관리자 권한은 해제할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "LAST_ADMIN_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "마지막 활성 관리자 권한은 해제할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ADMIN_ROLE_NOT_FOUND":
                    logger.error("ADMIN 시스템 권한 설정 오류", error, { module: "USERS" });

                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한 설정에 문제가 있습니다.",
                        },
                        { status: 500 }
                    );

                case "REQUESTER_INACTIVE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "유효하지 않은 사용자 계정입니다.",
                        },
                        { status: 401 }
                    );

                case "ROLE_READ_FORBIDDEN":
                case "ROLE_REMOVE_FORBIDDEN":
                case "ADMIN_PERMISSION_REQUIRED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "해당 작업에 대한 권한이 없습니다.",
                        },
                        { status: 403 }
                    );
            }
        }

        /**
         * 기타 사용자 권한 해제 오류 처리
         */
        logger.error("사용자 권한 해제 실패", error, { module: "USERS" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 해제에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const DELETE = withRequestLogging(
    "DELETE",
    "/api/users/[id]/roles/[roleId]",
    handleDELETE
);
