import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    FAVORITE_MENU_MESSAGES,
    FAVORITE_MENU_PERMISSION_CODE,
} from "@/features/favorite-menus/policy";

import {
    validateFavoriteMenuInput,
} from "@/features/favorite-menus/validation";

import {
    FavoriteMenuServiceError,
    getFavoriteMenus,
    saveFavoriteMenus,
} from "@/features/favorite-menus/service";

const RESPONSE_HEADERS = {
    "Cache-Control": "private, no-store",
};

/**
 * 빠른 메뉴 API 오류 응답
 */
function handleFavoriteMenuError(
    error: unknown,
    fallbackMessage: string,
) {
    if (error instanceof FavoriteMenuServiceError) {
        return NextResponse.json(
            {
                success: false,
                code: error.code,
                message: error.message,
            },
            {
                status: error.status,
                headers: RESPONSE_HEADERS,
            },
        );
    }

    // 동시 변경 또는 메뉴 FK 변경 충돌
    if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2034", "P2002", "P2003"].includes(error.code)
    ) {
        return NextResponse.json(
            {
                success: false,
                code: "FAVORITE_MENU_CONFLICT",
                message: FAVORITE_MENU_MESSAGES.MENU_CHANGED,
            },
            {
                status: 409,
                headers: RESPONSE_HEADERS,
            },
        );
    }

    console.error(fallbackMessage, error);

    return NextResponse.json(
        {
            success: false,
            message: fallbackMessage,
        },
        {
            status: 500,
            headers: RESPONSE_HEADERS,
        },
    );
}

/**
 * 빠른 메뉴 조회
 *
 * GET /api/favorite-menus
 */
export async function GET() {
    try {
        const auth = await requirePermission(
            FAVORITE_MENU_PERMISSION_CODE,
        );

        if (!auth.success) {
            return auth.response;
        }

        const data = await getFavoriteMenus(
            auth.user.userId,
            auth.effectivePermissions,
        );

        return NextResponse.json(
            {
                success: true,
                data,
            },
            { headers: RESPONSE_HEADERS },
        );
    } catch (error) {
        return handleFavoriteMenuError(
            error,
            FAVORITE_MENU_MESSAGES.LOAD_FAILED,
        );
    }
}

/**
 * 빠른 메뉴 전체 설정 저장
 *
 * PUT /api/favorite-menus
 */
export async function PUT(request: Request) {
    try {
        const auth = await requirePermission(
            FAVORITE_MENU_PERMISSION_CODE,
        );

        if (!auth.success) {
            return auth.response;
        }

        const body: unknown = await request.json().catch(() => null);
        const validation = validateFavoriteMenuInput(body);

        if (!validation.success) {
            return NextResponse.json(
                {
                    success: false,
                    message: validation.message,
                },
                {
                    status: 400,
                    headers: RESPONSE_HEADERS,
                },
            );
        }

        const data = await saveFavoriteMenus(
            auth.user,
            validation.data,
        );

        return NextResponse.json(
            {
                success: true,
                data,
            },
            { headers: RESPONSE_HEADERS },
        );
    } catch (error) {
        return handleFavoriteMenuError(
            error,
            FAVORITE_MENU_MESSAGES.SAVE_FAILED,
        );
    }
}
