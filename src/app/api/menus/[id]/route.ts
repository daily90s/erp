import { NextResponse } from "next/server";

import {
    requirePermission,
} from "@/lib/api-permission";

import {
    getMenu,
    updateMenu,
    MenuServiceError,
} from "@/features/menus/service";

import {
    handleMenuApiError,
} from "@/features/menus/api-error";

import type {
    UpdateMenuInput,
} from "@/features/menus/types";

/**
 * 메뉴 상세 API 경로 파라미터
 */
interface MenuRouteContext {
    params: Promise<{
        id: string;
    }>;
}

/**
 * 메뉴 수정 요청 허용 필드
 *
 * 메뉴 코드는 수정할 수 없습니다.
 */
const UPDATE_MENU_FIELDS = new Set([
    "parentMenuId",
    "menuName",
    "menuPath",
    "menuIcon",
    "sortOrder",
    "useYn",
]);

/**
 * URL 메뉴 ID 유효성 검사
 */
async function parseMenuId(
    context: MenuRouteContext
): Promise<number> {

    const { id } = await context.params;

    if (!/^[1-9]\d*$/.test(id)) {
        throw new MenuServiceError(
            "INVALID_MENU_ID",
            400,
            "메뉴 ID가 올바르지 않습니다."
        );
    }

    const menuId = Number(id);

    if (
        !Number.isSafeInteger(menuId) ||
        menuId <= 0 ||
        menuId > 2147483647
    ) {
        throw new MenuServiceError(
            "INVALID_MENU_ID",
            400,
            "메뉴 ID가 올바르지 않습니다."
        );
    }

    return menuId;
}

/**
 * 메뉴 상세 조회 API
 *
 * GET /api/menus/[id]
 *
 * - SYS_MENU_READ 권한 필요
 */
export async function GET(
    _request: Request,
    context: MenuRouteContext
) {

    try {

        const auth =
            await requirePermission("SYS_MENU_READ");

        if (!auth.success) {
            return auth.response;
        }

        const menuId =
            await parseMenuId(context);

        const menu =
            await getMenu(menuId);

        return NextResponse.json(
            {
                success: true,
                data: menu,
            },
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        return handleMenuApiError(
            error,
            "메뉴 상세 조회에 실패했습니다."
        );
    }
}

/**
 * 메뉴 정보 및 상태 수정 API
 *
 * PUT /api/menus/[id]
 *
 * - SYS_MENU_READ 권한 필요
 * - 정보 변경 시 SYS_MENU_UPDATE 권한 필요
 * - 상태 변경 시 SYS_MENU_UPDATE_STATUS 권한 필요
 * - 실제 변경된 항목을 기준으로 Service에서 검증
 */
export async function PUT(
    request: Request,
    context: MenuRouteContext
) {

    try {

        /**
         * 공통 인증 및 조회 권한 검사
         */
        const auth =
            await requirePermission("SYS_MENU_READ");

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 메뉴 수정 관련 권한 확인
         */
        const permissions =
            auth.effectivePermissions.permissions;

        const canUpdate =
            permissions.includes("SYS_MENU_UPDATE");

        const canUpdateStatus =
            permissions.includes(
                "SYS_MENU_UPDATE_STATUS"
            );

        if (!canUpdate && !canUpdateStatus) {
            throw new MenuServiceError(
                "MENU_UPDATE_FORBIDDEN",
                403,
                "메뉴 수정 권한이 없습니다."
            );
        }

        /**
         * 메뉴 ID 확인
         */
        const menuId =
            await parseMenuId(context);

        /**
         * 요청 데이터 조회
         */
        const body: unknown =
            await request.json();

        if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body)
        ) {
            throw new MenuServiceError(
                "INVALID_REQUEST_BODY",
                400,
                "메뉴 수정 요청 데이터가 올바르지 않습니다."
            );
        }

        const data =
            body as Record<string, unknown>;

        /**
         * 메뉴 코드 변경 요청 차단
         */
        if (
            Object.prototype.hasOwnProperty.call(
                data,
                "menuCode"
            ) ||
            Object.prototype.hasOwnProperty.call(
                data,
                "menu_code"
            )
        ) {
            throw new MenuServiceError(
                "MENU_CODE_IMMUTABLE",
                400,
                "메뉴 코드는 변경할 수 없습니다."
            );
        }

        /**
         * 허용하지 않은 수정 항목 차단
         */
        if (
            Object.keys(data).some(
                (key) =>
                    !UPDATE_MENU_FIELDS.has(key)
            )
        ) {
            throw new MenuServiceError(
                "INVALID_REQUEST_FIELD",
                400,
                "수정할 수 없는 항목이 포함되어 있습니다."
            );
        }

        /**
         * 수정 요청 데이터 확인
         */
        if (Object.keys(data).length === 0) {
            throw new MenuServiceError(
                "EMPTY_MENU_UPDATE",
                400,
                "수정할 항목이 없습니다."
            );
        }

        const input: UpdateMenuInput = {};

        /**
         * 상위 메뉴 변경
         */
        if (data.parentMenuId !== undefined) {

            if (
                data.parentMenuId !== null &&
                typeof data.parentMenuId !== "number"
            ) {
                throw new MenuServiceError(
                    "INVALID_PARENT_MENU_ID",
                    400,
                    "상위 메뉴 ID가 올바르지 않습니다."
                );
            }

            input.parentMenuId =
                data.parentMenuId;
        }

        /**
         * 메뉴명 변경
         */
        if (data.menuName !== undefined) {

            if (
                typeof data.menuName !== "string"
            ) {
                throw new MenuServiceError(
                    "INVALID_MENU_NAME",
                    400,
                    "메뉴명이 올바르지 않습니다."
                );
            }

            input.menuName = data.menuName;
        }

        /**
         * 메뉴 경로 변경
         */
        if (data.menuPath !== undefined) {

            if (
                data.menuPath !== null &&
                typeof data.menuPath !== "string"
            ) {
                throw new MenuServiceError(
                    "INVALID_MENU_PATH",
                    400,
                    "메뉴 경로가 올바르지 않습니다."
                );
            }

            input.menuPath = data.menuPath;
        }

        /**
         * 메뉴 아이콘 변경
         */
        if (data.menuIcon !== undefined) {

            if (
                data.menuIcon !== null &&
                typeof data.menuIcon !== "string"
            ) {
                throw new MenuServiceError(
                    "INVALID_MENU_ICON",
                    400,
                    "메뉴 아이콘이 올바르지 않습니다."
                );
            }

            input.menuIcon = data.menuIcon;
        }

        /**
         * 정렬 순서 변경
         */
        if (data.sortOrder !== undefined) {

            if (
                typeof data.sortOrder !== "number"
            ) {
                throw new MenuServiceError(
                    "INVALID_SORT_ORDER",
                    400,
                    "정렬 순서가 올바르지 않습니다."
                );
            }

            input.sortOrder = data.sortOrder;
        }

        /**
         * 메뉴 사용 상태 변경
         */
        if (data.useYn !== undefined) {

            if (
                data.useYn !== "Y" &&
                data.useYn !== "N"
            ) {
                throw new MenuServiceError(
                    "INVALID_MENU_STATUS",
                    400,
                    "메뉴 사용 상태가 올바르지 않습니다."
                );
            }

            input.useYn = data.useYn;
        }

        /**
         * 메뉴 수정 Service 호출
         *
         * - 요청자 권한 재검증
         * - 실제 변경 항목별 권한 검사
         * - 시스템 메뉴 보호
         * - 중복 및 순환 참조 검사
         * - 트랜잭션 기반 수정
         */
        const menu = await updateMenu(
            auth.user.userId,
            menuId,
            input
        );

        return NextResponse.json(
            {
                success: true,
                data: menu,
            },
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        return handleMenuApiError(
            error,
            "메뉴 수정에 실패했습니다."
        );
    }
}