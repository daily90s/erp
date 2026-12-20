import { NextResponse } from "next/server";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    publishPermissionChangedEvent,
} from "@/lib/events/event-bus";

import {
    getRoleMenuConfiguration,
    saveRoleMenuConfiguration,
} from "@/features/role-menus/service";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";


/**
 * 역할 ID 유효성 검사
 *
 * - 숫자로 구성된 문자열만 허용
 * - 양의 정수 확인
 * - MySQL INT 범위 확인
 */
function isValidRoleId(id: string): boolean {

    if (!/^\d+$/.test(id)) {
        return false;
    }

    const roleId = Number(id);

    return (
        Number.isSafeInteger(roleId) &&
        roleId > 0 &&
        roleId <= 2147483647
    );
}


/**
 * 공통 오류 응답 생성
 */
function errorResponse(
    message: string,
    status: number
) {

    return NextResponse.json(
        {
            success: false,
            message,
        },
        {
            status,
            headers: {
                "Cache-Control": "no-store",
            },
        }
    );
}


/**
 * 메뉴 접근 권한 설정 오류 처리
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
                return errorResponse(
                    "로그인이 필요합니다.",
                    401
                );

            case "ADMIN_PERMISSION_REQUIRED":
                return errorResponse(
                    "메뉴 접근 권한 설정 권한이 없습니다.",
                    403
                );

            case "INVALID_ROLE_ID":
                return errorResponse(
                    "올바르지 않은 역할 ID입니다.",
                    400
                );

            case "ROLE_NOT_FOUND":
                return errorResponse(
                    "존재하지 않는 역할입니다.",
                    404
                );

            case "ROLE_INACTIVE":
                return errorResponse(
                    "사용 중지된 역할은 설정할 수 없습니다.",
                    400
                );

            case "PROTECTED_ROLE":
                return errorResponse(
                    "시스템 역할은 메뉴 접근 권한 설정 대상이 아닙니다.",
                    403
                );

            case "INVALID_MENU_REQUEST":
                return errorResponse(
                    "올바르지 않은 요청 데이터입니다.",
                    400
                );

            case "INVALID_MENU_IDS":
                return errorResponse(
                    "올바르지 않은 메뉴 ID가 포함되어 있습니다.",
                    400
                );

            case "DUPLICATE_MENU_ID":
                return errorResponse(
                    "중복된 메뉴 ID가 존재합니다.",
                    400
                );

            case "MENU_NOT_CONFIGURABLE":
                return errorResponse(
                    "설정할 수 없는 메뉴가 포함되어 있습니다.",
                    403
                );

            case "INHERITED_MENU_ALREADY_ASSIGNED":
                return errorResponse(
                    "상속받은 메뉴는 중복 부여할 수 없습니다.",
                    403
                );

            case "ROLE_MENU_CONFIGURATION_CONFLICT":
                return errorResponse(
                    "메뉴 접근 권한이 변경되었습니다. 다시 조회한 후 저장해 주세요.",
                    409
                );
        }
    }

    /**
     * 기타 서버 오류 처리
     */
    logger.error("ROLE_MENUS 처리 오류", error, { module: "ROLE_MENUS" });

    return errorResponse(
        fallbackMessage,
        500
    );
}


/**
 * 역할별 메뉴 접근 권한 조회
 *
 * GET /api/role-menus/{id}
 *
 * - 로그인 인증 필요
 * - 시스템 관리 권한 필요
 * - 설정 가능한 화면 메뉴 조회
 * - 직접 부여 및 상속 부여 구분
 * - 시스템 관리 영역 제외
 * - 메뉴 접근 권한 관리 조회 권한 필요
 */
async function handleGET(
    _request: Request,
    context: {
        params: Promise<{ id: string }>
    }
) {

    try {

        /**
         * 1. 공통 인증 및 조회 권한 검사
         */
        const auth =
            await requirePermission(
                "SYS_MENU_ACCESS_READ"
            );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 2. 역할 ID 조회 및 검증
         */
        const { id } = await context.params;

        if (!isValidRoleId(id)) {

            return errorResponse(
                "올바르지 않은 역할 ID입니다.",
                400
            );
        }

        const roleId = Number(id);

        /**
         * 3. 역할별 메뉴 접근 권한 조회
         *
         * 서비스 내부에서 요청자 권한 및
         * 설정 대상 역할을 추가 검증합니다.
         */
        const configuration =
            await getRoleMenuConfiguration(
                roleId,
                auth.user.userId
            );

        /**
         * 4. 조회 결과 반환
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
            "역할별 메뉴 접근 권한 조회에 실패했습니다."
        );
    }
}


/**
 * 역할별 메뉴 접근 권한 일괄 저장
 *
 * PUT /api/role-menus/{id}
 *
 * - 로그인 인증 필요
 * - 시스템 관리 권한 필요
 * - 기존 직접 부여 메뉴와 변경 대상 검증
 * - 다른 관리자의 선행 변경 감지
 * - 변경된 메뉴 매핑만 등록 및 삭제
 * - 기존 상세 권한 및 예외 권한 유지
 * - 저장 완료 후 실시간 권한 변경 이벤트 발행
 * - 메뉴 접근 권한 관리 조회 및 수정 권한 필요
 */
async function handlePUT(
    request: Request,
    context: {
        params: Promise<{ id: string }>
    }
) {

    try {

        /**
         * 1. 공통 인증 및 조회 권한 검사
         */
        const auth =
            await requirePermission(
                "SYS_MENU_ACCESS_READ"
            );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 2. 메뉴 접근 권한 관리 수정 권한 검사
         *
         * 공통 인증 과정에서 조회한
         * 유효 권한 정보를 재사용합니다.
         */
        if (
            !auth.effectivePermissions.permissions.includes(
                "SYS_MENU_ACCESS_UPDATE"
            )
        ) {

            return errorResponse(
                "메뉴 접근 권한 수정 권한이 없습니다.",
                403
            );
        }

        /**
         * 2. 역할 ID 조회 및 검증
         */
        const { id } = await context.params;

        if (!isValidRoleId(id)) {

            return errorResponse(
                "올바르지 않은 역할 ID입니다.",
                400
            );
        }

        const roleId = Number(id);

        /**
         * 3. 요청 데이터 조회
         */
        const body = await request.json()
            .catch(() => null);

        /**
         * 4. 요청 데이터 구조 검증
         *
         * 각 메뉴 ID의 세부 유효성 검증은
         * 서비스 내부에서 수행합니다.
         */
        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body) ||
            !Array.isArray(body.originalMenuIds) ||
            !Array.isArray(body.targetMenuIds)
        ) {

            return errorResponse(
                "올바르지 않은 요청 데이터입니다.",
                400
            );
        }

        /**
         * 5. 역할별 메뉴 접근 권한 저장
         *
         * 서비스 내부에서 다음 항목을 검증합니다.
         *
         * - 요청자 시스템 관리 권한
         * - 설정 대상 역할 상태
         * - 시스템 역할 보호
         * - 메뉴 활성 상태
         * - 시스템 관리 메뉴 보호
         * - 상속 메뉴 중복 부여 방지
         * - 다른 관리자의 선행 변경 여부
         */
        const result =
            await saveRoleMenuConfiguration(
                roleId,
                {
                    originalMenuIds:
                    body.originalMenuIds,

                    targetMenuIds:
                    body.targetMenuIds,
                },
                auth.user.userId
            );

        /**
         * 6. 실시간 권한 변경 이벤트 발행
         *
         * DB 트랜잭션 완료 후 실제 변경 사항이
         * 존재하는 경우에만 이벤트를 발행합니다.
         *
         * 이벤트 발행 실패는 이미 완료된
         * DB 저장 결과에 영향을 주지 않습니다.
         */
        if (
            result.changedCount > 0 &&
            result.affectedUserIds.length > 0
        ) {

            try {

                await publishPermissionChangedEvent({
                    scope: "USERS",

                    userIds:
                    result.affectedUserIds,
                });

            } catch (eventError) {

                logger.error("메뉴 접근 권한 변경 이벤트 발행 실패", eventError, { module: "ROLE_MENUS" });
            }
        }

        /**
         * 7. 저장 결과 반환
         */
        return NextResponse.json(
            {
                success: true,

                message:
                    result.changedCount > 0
                        ? "메뉴 접근 권한이 저장되었습니다."
                        : "변경된 메뉴 접근 권한이 없습니다.",

                data: result,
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
            "역할별 메뉴 접근 권한 저장에 실패했습니다."
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/role-menus/[id]",
    handleGET
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/role-menus/[id]",
    handlePUT
);
