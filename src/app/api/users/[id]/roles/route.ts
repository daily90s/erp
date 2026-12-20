import { NextResponse } from "next/server";
import {
    getUserRoles,
    assignUserRole,
    saveUserRoles,
} from "@/features/user-roles/service";
import { requirePermission } from "@/lib/permissions/api-permission";
import { publishPermissionChangedEvent } from "@/lib/events/event-bus";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 사용자별 보유 권한 조회
 *
 * GET /api/users/{id}/roles
 *
 * - 로그인 인증 필요
 * - SYS_PERMISSION_USER_READ 권한 필요
 * - 직접 부여된 권한만 조회
 * - 기본 USER 권한 제외
 * - 상속받은 권한 제외
 * - 비활성 권한도 조회 대상에 포함
 */
async function handleGET(
    _request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        // 사용자 권한 관리 조회 권한 검사
        const auth = await requirePermission("SYS_PERMISSION_USER_READ");

        if (!auth.success) {
            return auth.response;
        }

        // 대상 사용자 ID 조회
        const { id } = await context.params;
        const userId = Number(id);

        // 사용자 ID 유효성 검사
        if (
            !Number.isSafeInteger(userId) ||
            userId <= 0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사용자 ID입니다.",
                },
                { status: 400 }
            );
        }

        // 사용자별 보유 권한 조회
        const roles = await getUserRoles(userId);

        return NextResponse.json({
            success: true,
            data: roles,
        });

    } catch (error) {

        // 대상 사용자 존재 여부 오류 처리
        if (
            error instanceof Error &&
            error.message === "USER_NOT_FOUND"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "존재하지 않는 사용자입니다.",
                },
                { status: 404 }
            );
        }

        logger.error("사용자별 보유 권한 조회 실패", error, { module: "USERS" });

        return NextResponse.json(
            {
                success: false,
                message: "사용자 권한 조회에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 사용자 권한 부여
 *
 * POST /api/users/{id}/roles
 *
 * - 로그인 인증 필요
 * - 사용자 권한 부여 권한 필요
 * - ADMIN 권한 부여 및 ADMIN 대상 변경은 서비스에서 별도 검증
 * - 권한 부여 완료 후 실시간 권한 변경 이벤트 발행
 */
async function handlePOST(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 사용자 권한 부여 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. SYS_PERMISSION_USER_ASSIGN 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("SYS_PERMISSION_USER_ASSIGN");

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

        const { id } = await context.params;
        const userId = Number(id);
        const body = await request.json();

        /**
         * 권한 ID 입력값 정규화
         */
        const roleId =
            typeof body?.role_id === "number" ||
            typeof body?.role_id === "string"
                ? Number(body.role_id)
                : NaN;

        if (
            !Number.isInteger(userId) ||
            userId <= 0 ||
            !Number.isInteger(roleId) ||
            roleId <= 0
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
         * 사용자 권한 부여
         *
         * 인증된 요청자의 사용자 ID를 함께 전달하여
         * 서비스 트랜잭션 내부에서 요청자 계정 및 시스템 권한 보호 검증
         */
        const result = await assignUserRole(
            userId,
            roleId,
            auth.user.userId
        );

        /**
         * 실시간 권한 변경 이벤트 발행
         *
         * 권한 부여 트랜잭션이 정상적으로 완료된 이후
         * 권한을 부여받은 사용자에게 이벤트를 전달합니다.
         *
         * Redis 이벤트 발행 실패는
         * DB 저장 결과에 영향을 주지 않습니다.
         */
        await publishPermissionChangedEvent({
            scope: "USERS",
            userIds: [userId],
        });

        return NextResponse.json(
            { success: true, data: result },
            { status: 201 }
        );
    } catch (error) {
        /**
         * Prisma 데이터베이스 제약조건 오류 처리
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error
        ) {
            if (error.code === "P2002") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "이미 부여된 권한입니다.",
                    },
                    { status: 409 }
                );
            }

            if (error.code === "P2003") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "사용자 또는 권한 정보가 변경되었습니다.",
                    },
                    { status: 409 }
                );
            }
        }

        /**
         * 사용자 권한 부여 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case "USER_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 사용자입니다.",
                        },
                        { status: 404 }
                    );

                case "ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "ROLE_INACTIVE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "비활성화된 권한은 부여할 수 없습니다.",
                        },
                        { status: 409 }
                    );

                case "ROLE_ALREADY_ASSIGNED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "이미 부여된 권한입니다.",
                        },
                        { status: 409 }
                    );

                case "REQUESTER_INACTIVE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "유효하지 않은 사용자 계정입니다.",
                        },
                        { status: 401 }
                    );

                case "ADMIN_PERMISSION_REQUIRED":
                case "ROLE_READ_FORBIDDEN":
                case "ROLE_ASSIGN_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "해당 작업에 대한 권한이 없습니다.",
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

                case "DEFAULT_ROLE_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "기본 USER 권한은 수동으로 부여할 수 없습니다.",
                        },
                        { status: 403 }
                    );
            }
        }

        /**
         * 기타 사용자 권한 부여 오류 처리
         */
        logger.error("사용자 권한 부여 실패", error, { module: "USERS" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 부여에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 사용자 권한 일괄 저장
 *
 * PUT /api/users/{id}/roles
 *
 * - 사용자 권한 조회 권한 필요
 * - 최초 조회 권한 및 최종 권한 목록 검증
 * - 권한 부여 및 해제 권한 개별 검사
 * - 실제 변경된 권한만 처리
 * - 전체 변경을 하나의 트랜잭션으로 처리
 * - 실제 변경 사항이 존재하는 경우 실시간 권한 변경 이벤트 발행
 */
async function handlePUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        // 사용자 권한 관리 조회 권한 확인
        const auth = await requirePermission("SYS_PERMISSION_USER_READ");

        if (!auth.success) {
            return auth.response;
        }

        // 대상 사용자 ID 조회
        const { id } = await context.params;
        const userId = Number(id);

        if (
            !Number.isSafeInteger(userId) ||
            userId <= 0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사용자 ID입니다.",
                },
                { status: 400 }
            );
        }

        // 요청 데이터 조회
        const body = await request.json().catch(() => null);

        const originalRoleIds = body?.original_role_ids;
        const targetRoleIds = body?.target_role_ids;

        // 권한 ID 목록 유효성 검사
        const isValidRoleIds = (
            value: unknown
        ): value is number[] => {
            return (
                Array.isArray(value) &&
                value.every(
                    (roleId) =>
                        typeof roleId === "number" &&
                        Number.isSafeInteger(roleId) &&
                        roleId > 0
                ) &&
                new Set(value).size === value.length
            );
        };

        if (
            !isValidRoleIds(originalRoleIds) ||
            !isValidRoleIds(targetRoleIds)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 권한 목록입니다.",
                },
                { status: 400 }
            );
        }

        // 서버에서 확인한 상세 기능 권한
        const permissions = new Set(
            auth.effectivePermissions.permissions
        );

        const canAssign = permissions.has(
            "SYS_PERMISSION_USER_ASSIGN"
        );

        const canRemove = permissions.has(
            "SYS_PERMISSION_USER_REMOVE"
        );

        // 부여 및 해제 권한이 모두 없는 경우
        if (!canAssign && !canRemove) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한을 변경할 수 없습니다.",
                },
                { status: 403 }
            );
        }

        // 사용자 권한 일괄 저장
        const result = await saveUserRoles(
            userId,
            originalRoleIds,
            targetRoleIds,
            auth.user.userId
        );

        /**
         * 실시간 권한 변경 이벤트 발행
         *
         * 전체 DB 트랜잭션이 정상적으로 완료된 이후
         * 실제 권한 부여 또는 해제가 발생한 경우에만
         * 해당 사용자에게 이벤트를 전달합니다.
         *
         * 여러 권한이 동시에 변경되더라도
         * 하나의 권한 변경 이벤트만 발행합니다.
         *
         * Redis 이벤트 발행 실패는
         * DB 저장 결과에 영향을 주지 않습니다.
         */
        if (
            result.assignedCount > 0 ||
            result.removedCount > 0
        ) {
            await publishPermissionChangedEvent({
                scope: "USERS",
                userIds: [userId],
            });
        }

        return NextResponse.json({
            success: true,
            message: "사용자 권한이 저장되었습니다.",
            data: result,
        });

    } catch (error) {

        // Prisma 데이터베이스 제약조건 오류 처리
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            (
                error.code === "P2002" ||
                error.code === "P2003" ||
                error.code === "P2025"
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사용자 또는 권한 정보가 변경되었습니다.",
                },
                { status: 409 }
            );
        }

        // 서비스 검증 오류 처리
        if (error instanceof Error) {

            const errorResponses: Record<
                string,
                { status: number; message: string }
            > = {
                INVALID_ROLE_IDS: {
                    status: 400,
                    message: "올바르지 않은 권한 목록입니다.",
                },
                REQUESTER_INACTIVE: {
                    status: 401,
                    message: "유효하지 않은 사용자 계정입니다.",
                },
                USER_NOT_FOUND: {
                    status: 404,
                    message: "존재하지 않는 사용자입니다.",
                },
                ROLE_NOT_FOUND: {
                    status: 404,
                    message: "존재하지 않는 권한입니다.",
                },
                USER_ROLE_NOT_FOUND: {
                    status: 404,
                    message: "부여되지 않은 권한입니다.",
                },
                ROLE_ASSIGN_FORBIDDEN: {
                    status: 403,
                    message: "권한 부여 기능을 사용할 수 없습니다.",
                },
                ROLE_REMOVE_FORBIDDEN: {
                    status: 403,
                    message: "권한 해제 기능을 사용할 수 없습니다.",
                },
                ADMIN_PERMISSION_REQUIRED: {
                    status: 403,
                    message: "관리자 권한이 필요한 작업입니다.",
                },
                DEFAULT_ROLE_PROTECTED: {
                    status: 403,
                    message: "기본 USER 권한은 변경할 수 없습니다.",
                },
                CANNOT_REMOVE_OWN_ADMIN: {
                    status: 403,
                    message: "자신의 ADMIN 권한은 해제할 수 없습니다.",
                },
                LAST_ADMIN_PROTECTED: {
                    status: 409,
                    message: "마지막 관리자 권한은 해제할 수 없습니다.",
                },
                ROLE_INACTIVE: {
                    status: 409,
                    message: "비활성화된 권한은 부여할 수 없습니다.",
                },
                ROLE_ALREADY_ASSIGNED: {
                    status: 409,
                    message: "이미 부여된 권한입니다.",
                },
                USER_ROLES_CHANGED: {
                    status: 409,
                    message: "다른 요청에서 권한이 변경되었습니다. 다시 조회해 주세요.",
                },
                ROLE_READ_FORBIDDEN: {
                    status: 403,
                    message: "사용자 권한 조회 권한이 없습니다.",
                },
                ROLE_CHANGE_FORBIDDEN: {
                    status: 403,
                    message: "권한을 변경할 수 없습니다.",
                },
            };

            const response = errorResponses[error.message];

            if (response) {
                return NextResponse.json(
                    {
                        success: false,
                        message: response.message,
                    },
                    { status: response.status }
                );
            }
        }

        logger.error("사용자 권한 일괄 저장 실패", error, { module: "USERS" });

        return NextResponse.json(
            {
                success: false,
                message: "사용자 권한 저장에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/users/[id]/roles",
    handleGET
);

export const POST = withRequestLogging(
    "POST",
    "/api/users/[id]/roles",
    handlePOST
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/users/[id]/roles",
    handlePUT
);
