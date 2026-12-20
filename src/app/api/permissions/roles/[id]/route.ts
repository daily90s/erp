import { NextResponse } from "next/server";

import { requirePermission } from "@/lib/permissions/api-permission";
import { publishPermissionChangedEvent } from "@/lib/events/event-bus";

import {
    getRolePermissionConfiguration,
    saveRolePermissionConfiguration,
} from "@/features/permissions/configuration/role-service";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 역할별 상세 권한 설정 오류 처리
 *
 * GET 및 PUT 요청에서 공통 사용합니다.
 */
function handleConfigurationError(
    error: unknown,
    fallbackMessage: string
) {

    if (error instanceof Error) {

        switch (error.message) {

            case "REQUESTER_INACTIVE":
                return NextResponse.json(
                    {
                        success: false,
                        message: "로그인이 필요합니다.",
                    },
                    { status: 401 }
                );

            case "ADMIN_PERMISSION_REQUIRED":
                return NextResponse.json(
                    {
                        success: false,
                        message: "상세 권한 설정 권한이 없습니다.",
                    },
                    { status: 403 }
                );

            case "ROLE_NOT_FOUND":
                return NextResponse.json(
                    {
                        success: false,
                        message: "존재하지 않는 역할입니다.",
                    },
                    { status: 404 }
                );

            case "ROLE_INACTIVE":
                return NextResponse.json(
                    {
                        success: false,
                        message: "사용 중지된 역할은 설정할 수 없습니다.",
                    },
                    { status: 400 }
                );

            case "ADMIN_ROLE_PROTECTED":
                return NextResponse.json(
                    {
                        success: false,
                        message: "ADMIN 역할은 상세 권한 설정 대상이 아닙니다.",
                    },
                    { status: 403 }
                );

            case "INVALID_PERMISSION_CHANGES":
                return NextResponse.json(
                    {
                        success: false,
                        message: "올바르지 않은 상세 권한 변경 정보입니다.",
                    },
                    { status: 400 }
                );

            case "DUPLICATE_PERMISSION_IDS":
                return NextResponse.json(
                    {
                        success: false,
                        message: "중복된 상세 권한 정보가 존재합니다.",
                    },
                    { status: 400 }
                );

            case "PERMISSION_NOT_CONFIGURABLE":
                return NextResponse.json(
                    {
                        success: false,
                        message: "설정할 수 없는 상세 권한이 포함되어 있습니다.",
                    },
                    { status: 403 }
                );

            case "INHERITED_PERMISSION_PROTECTED":
                return NextResponse.json(
                    {
                        success: false,
                        message: "상속받은 상세 권한은 직접 해제할 수 없습니다.",
                    },
                    { status: 403 }
                );
        }
    }

    /**
     * 기타 서버 오류 처리
     */
    logger.error("PERMISSIONS 처리 오류", error, { module: "PERMISSIONS" });

    return NextResponse.json(
        {
            success: false,
            message: fallbackMessage,
        },
        { status: 500 }
    );
}

/**
 * 역할 ID 유효성 검사
 *
 * MySQL INT 범위 기준으로 검증합니다.
 */
function isValidRoleId(roleId: number): boolean {

    return (
        Number.isSafeInteger(roleId) &&
        roleId > 0 &&
        roleId <= 2147483647
    );
}

/**
 * 역할별 상세 권한 설정 조회
 *
 * GET /api/permissions/roles/{id}
 *
 * - 로그인 인증 필요
 * - 상세 권한 설정 조회 권한 필요
 * - 시스템 관리 권한 필요
 * - 역할에 부여된 메뉴 접근 권한 반영
 * - 직접 부여 및 상속 상세 권한 조회
 * - 시스템 메뉴 및 하위 메뉴 제외
 */
async function handleGET(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {

    try {

        /**
         * 1. 공통 인증 및 조회 권한 검사
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_DETAIL_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 2. 역할 ID 조회
         */
        const { id } = await context.params;

        const roleId = Number(id);

        /**
         * 3. 역할 ID 유효성 검사
         */
        if (!isValidRoleId(roleId)) {

            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 역할 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 4. 역할별 상세 권한 설정 정보 조회
         *
         * 서비스 내부에서 시스템 관리 권한 및
         * 설정 대상 역할을 추가 검증합니다.
         */
        const configuration =
            await getRolePermissionConfiguration(
                roleId,
                auth.user.userId
            );

        /**
         * 5. 조회 결과 반환
         */
        return NextResponse.json(
            {
                success: true,
                data: configuration,
            },
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        return handleConfigurationError(
            error,
            "역할별 상세 권한 조회에 실패했습니다."
        );
    }
}

/**
 * 역할별 상세 권한 설정 저장
 *
 * PUT /api/permissions/roles/{id}
 *
 * - 로그인 인증 필요
 * - 상세 권한 설정 조회 및 수정 권한 필요
 * - 시스템 관리 권한 필요
 * - 변경된 상세 권한만 저장
 * - 시스템 메뉴 및 하위 메뉴 설정 방지
 * - 상속받은 상세 권한 직접 해제 방지
 * - 트랜잭션을 통한 일괄 저장
 * - 저장 완료 후 실시간 권한 변경 이벤트 발행
 */
async function handlePUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {

    try {

        /**
         * 1. 공통 인증 및 조회 권한 검사
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_DETAIL_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 2. 상세 권한 설정 수정 권한 검사
         *
         * 공통 인증 과정에서 조회한
         * 유효 권한 정보를 재사용합니다.
         */
        if (
            !auth.effectivePermissions.permissions.includes(
                "SYS_PERMISSION_DETAIL_UPDATE"
            )
        ) {

            return NextResponse.json(
                {
                    success: false,
                    message: "역할별 상세 권한 수정 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

        /**
         * 3. 역할 ID 조회 및 검증
         */
        const { id } = await context.params;

        const roleId = Number(id);

        if (!isValidRoleId(roleId)) {

            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 역할 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 4. 요청 데이터 조회
         */
        const body = await request.json()
            .catch(() => null);

        /**
         * 5. 요청 데이터 유효성 검사
         */
        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body) ||
            !Array.isArray(body.changes)
        ) {

            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 요청 데이터입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 6. 역할별 상세 권한 저장
         *
         * 서비스 내부에서 다음 항목을 검증합니다.
         *
         * - 요청자 시스템 관리 권한
         * - 대상 역할 상태
         * - 메뉴 접근 권한
         * - 상세 기능 권한 사용 상태
         * - 시스템 메뉴 보호
         * - 상속 상세 권한 보호
         */
        const result =
            await saveRolePermissionConfiguration(
                roleId,
                body.changes,
                auth.user.userId
            );

        /**
         * 7. 실시간 권한 변경 이벤트 발행
         *
         * DB 트랜잭션이 정상적으로 완료된 이후
         * 실제 변경 사항이 존재하는 경우에만 발행합니다.
         *
         * 직접 부여 및 역할 상속 관계를 통해
         * 영향받는 사용자에게 이벤트를 전달합니다.
         *
         * Redis 이벤트 발행 실패는
         * DB 저장 결과에 영향을 주지 않습니다.
         */
        if (
            result.changedCount > 0 &&
            result.affectedUserIds.length > 0
        ) {
            await publishPermissionChangedEvent({
                scope: "USERS",
                userIds: result.affectedUserIds,
            });
        }

        /**
         * 8. 저장 결과 반환
         */
        return NextResponse.json({
            success: true,

            message:
                result.changedCount > 0
                    ? "상세 권한이 저장되었습니다."
                    : "변경된 상세 권한이 없습니다.",

            data: result,
        });

    } catch (error) {

        return handleConfigurationError(
            error,
            "역할별 상세 권한 저장에 실패했습니다."
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/permissions/roles/[id]",
    handleGET
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/permissions/roles/[id]",
    handlePUT
);
