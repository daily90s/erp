import { createApiError } from "@/lib/api-error";

import type {
    FavoriteMenuResult,
    FavoriteMenuInput,
} from "@/features/favorite-menus/types";

import {
    FAVORITE_MENU_MESSAGES,
} from "@/features/favorite-menus/policy";

/**
 * 빠른 메뉴 공통 API 요청
 */
async function requestFavoriteMenuApi(
    fallbackMessage: string,
    options?: RequestInit,
): Promise<FavoriteMenuResult> {
    const response = await fetch(
        "/api/favorite-menus",
        {
            ...options,
            cache: "no-store",
        },
    );

    if (!response.ok) {
        throw await createApiError(
            response,
            fallbackMessage,
        );
    }

    const result: {
        success?: boolean;
        data?: FavoriteMenuResult;
        message?: string;
    } = await response.json();

    if (!result.success || result.data === undefined) {
        throw new Error(
            result.message || fallbackMessage,
        );
    }

    return result.data;
}

/**
 * 사용자별 빠른 메뉴 조회
 */
export function getFavoriteMenusApi(
    signal?: AbortSignal,
): Promise<FavoriteMenuResult> {
    return requestFavoriteMenuApi(
        FAVORITE_MENU_MESSAGES.LOAD_FAILED,
        { signal },
    );
}

/**
 * 빠른 메뉴 전체 설정 저장
 */
export function saveFavoriteMenusApi(
    input: FavoriteMenuInput,
): Promise<FavoriteMenuResult> {
    return requestFavoriteMenuApi(
        FAVORITE_MENU_MESSAGES.SAVE_FAILED,
        {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(input),
        },
    );
}
