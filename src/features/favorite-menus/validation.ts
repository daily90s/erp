import type {
    FavoriteMenuInput,
} from "@/features/favorite-menus/types";

import {
    MAX_FAVORITE_MENUS,
    FAVORITE_MENU_MESSAGES,
} from "@/features/favorite-menus/policy";

/**
 * 빠른 메뉴 입력 검증 결과
 */
export type FavoriteMenuValidationResult =
    | {
        success: true;
        data: FavoriteMenuInput;
    }
    | {
        success: false;
        message: string;
    };

/**
 * 빠른 메뉴 저장 요청 검증
 */
export function validateFavoriteMenuInput(
    input: unknown,
): FavoriteMenuValidationResult {

    // 요청 데이터 형식 검증
    if (
        typeof input !== "object" ||
        input === null ||
        Array.isArray(input)
    ) {
        return {
            success: false,
            message: FAVORITE_MENU_MESSAGES.INVALID_INPUT,
        };
    }

    const { menuIds } =
        input as Record<string, unknown>;

    // 메뉴 목록 형식 검증
    if (!Array.isArray(menuIds)) {
        return {
            success: false,
            message: FAVORITE_MENU_MESSAGES.INVALID_INPUT,
        };
    }

    // 최대 등록 개수 검증
    if (menuIds.length > MAX_FAVORITE_MENUS) {
        return {
            success: false,
            message: FAVORITE_MENU_MESSAGES.MAX_COUNT_EXCEEDED,
        };
    }

    // 메뉴 식별자 검증
    if (
        !menuIds.every(
            (menuId) =>
                typeof menuId === "number" &&
                Number.isSafeInteger(menuId) &&
                menuId > 0 &&
                menuId <= 2147483647,
        )
    ) {
        return {
            success: false,
            message: FAVORITE_MENU_MESSAGES.INVALID_INPUT,
        };
    }

    // 중복 메뉴 검증
    if (new Set(menuIds).size !== menuIds.length) {
        return {
            success: false,
            message: FAVORITE_MENU_MESSAGES.INVALID_INPUT,
        };
    }

    return {
        success: true,
        data: {
            menuIds,
        },
    };
}
