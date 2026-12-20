import { prisma } from "@/lib/database/prisma";
import type { Prisma } from "@/generated/prisma/client";

import {
    getEffectivePermissions,
    type EffectivePermissions,
} from "@/features/permissions/effective/service";

import type {
    PermissionCheckResult,
} from "@/lib/permissions/api-permission";

import {
    EXCLUDED_FAVORITE_MENU_CODES,
    FAVORITE_MENU_MESSAGES,
    FAVORITE_MENU_PERMISSION_CODE,
} from "@/features/favorite-menus/policy";

import type {
    FavoriteMenuOption,
    FavoriteMenuItem,
    FavoriteMenuResult,
    FavoriteMenuInput,
} from "@/features/favorite-menus/types";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 공통 API 인증을 통과한 사용자 정보
 */
type AuthenticatedUser = Extract<
    PermissionCheckResult,
    { success: true }
>["user"];

/**
 * 빠른 메뉴 서비스 오류
 */
export class FavoriteMenuServiceError extends Error {
    constructor(
        public readonly code: string,
        public readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = "FavoriteMenuServiceError";
    }
}

/**
 * 접근 가능한 화면 메뉴 목록 구성
 *
 * 기존 사이드바 계층을 순회하며 그룹 메뉴와 홈을 제외한다.
 * 실제 접근 권한은 유효 메뉴 코드 목록으로 재확인한다.
 */
function getAvailableMenus(
    effectivePermissions: EffectivePermissions,
): FavoriteMenuOption[] {
    const accessibleCodes = new Set(
        effectivePermissions.menus,
    );
    const visited = new Set<number>();
    const availableMenus: FavoriteMenuOption[] = [];

    function visit(
        menus: EffectivePermissions["sidebarMenus"],
    ) {
        for (const menu of menus) {
            if (visited.has(menu.menuId)) {
                continue;
            }

            visited.add(menu.menuId);

            const path = menu.menuPath;

            if (
                path &&
                path.startsWith("/") &&
                !path.startsWith("//") &&
                !path.includes("\\") &&
                path !== "/" &&
                accessibleCodes.has(menu.menuCode) &&
                !EXCLUDED_FAVORITE_MENU_CODES.has(menu.menuCode)
            ) {
                availableMenus.push({
                    menuId: menu.menuId,
                    menuCode: menu.menuCode,
                    menuName: menu.menuName,
                    menuPath: path,
                    menuIcon: menu.menuIcon,
                });
            }

            visit(menu.children);
        }
    }

    visit(effectivePermissions.sidebarMenus);

    return availableMenus;
}

/**
 * 사용자별 빠른 메뉴 조회
 *
 * 접근 권한이 회수되거나 비활성화된 메뉴는 표시하지 않는다.
 * 조회 과정에서 기존 저장 설정을 삭제하지 않는다.
 */
async function getFavoriteMenus(
    userId: number,
    effectivePermissions: EffectivePermissions,
): Promise<FavoriteMenuResult> {
    const availableMenus = getAvailableMenus(
        effectivePermissions,
    );
    const menuMap = new Map(
        availableMenus.map(menu => [menu.menuId, menu]),
    );

    const rows = await prisma.user_favorite_menus.findMany({
        where: {
            user_id: userId,
        },
        select: {
            menu_id: true,
            sort_order: true,
        },
        orderBy: {
            sort_order: "asc",
        },
    });

    const favorites: FavoriteMenuItem[] = [];

    for (const row of rows) {
        const menu = menuMap.get(row.menu_id);

        if (menu) {
            favorites.push({
                ...menu,
                sortOrder: row.sort_order,
            });
        }
    }

    return {
        availableMenus,
        favorites,
    };
}

/**
 * 저장 트랜잭션 내 현재 사용자 및 홈 접근 권한 재검증
 *
 * 동일 사용자의 빠른 메뉴 저장 요청을 계정 행 잠금으로 직렬화한다.
 */
async function getSavePermissions(
    tx: Prisma.TransactionClient,
    authenticatedUser: AuthenticatedUser,
): Promise<EffectivePermissions> {
    const userId = authenticatedUser.userId;

    await tx.$queryRaw<Array<{ user_id: number }>>`
        SELECT user_id
        FROM users
        WHERE user_id = ${userId}
        FOR UPDATE
    `;

    const user = await tx.users.findUnique({
        where: {
            user_id: userId,
        },
        select: {
            employee_id: true,
            login_id: true,
            is_active: true,
            auth_version: true,
            password_change_required: true,
        },
    });

    if (
        !user ||
        !user.is_active ||
        user.password_change_required ||
        user.employee_id !== authenticatedUser.employeeId ||
        user.login_id !== authenticatedUser.loginId ||
        user.auth_version !== authenticatedUser.authVersion ||
        authenticatedUser.expiresAt <= Date.now()
    ) {
        throw new FavoriteMenuServiceError(
            "FAVORITE_MENU_UNAUTHORIZED",
            401,
            "로그인이 필요합니다.",
        );
    }

    const effectivePermissions = await getEffectivePermissions(
        userId,
        tx,
    );

    if (
        !effectivePermissions.menus.includes("DASHBOARD") ||
        !effectivePermissions.permissions.includes(
            FAVORITE_MENU_PERMISSION_CODE,
        )
    ) {
        throw new FavoriteMenuServiceError(
            "FAVORITE_MENU_FORBIDDEN",
            403,
            FAVORITE_MENU_MESSAGES.MENU_CHANGED,
        );
    }

    return effectivePermissions;
}

/**
 * 사용자별 빠른 메뉴 목록 저장
 *
 * 검증된 메뉴 ID 배열 순서로 순번을 부여한다.
 * 기존 등록 정보는 보존하며 순번 변경 시 수정 정보를 기록한다.
 * 전체 목록 변경은 하나의 트랜잭션으로 처리한다.
 */
async function saveFavoriteMenus(
    authenticatedUser: AuthenticatedUser,
    input: FavoriteMenuInput,
): Promise<FavoriteMenuResult> {
    return prisma.$transaction(async tx => {
        const effectivePermissions = await getSavePermissions(
            tx,
            authenticatedUser,
        );

        const availableMenus = getAvailableMenus(
            effectivePermissions,
        );
        const menuMap = new Map(
            availableMenus.map(menu => [menu.menuId, menu]),
        );

        const favorites: FavoriteMenuItem[] = [];

        for (const [index, menuId] of input.menuIds.entries()) {
            const menu = menuMap.get(menuId);

            if (!menu) {
                throw new FavoriteMenuServiceError(
                    "FAVORITE_MENU_UNAVAILABLE",
                    409,
                    FAVORITE_MENU_MESSAGES.MENU_CHANGED,
                );
            }

            favorites.push({
                ...menu,
                sortOrder: index + 1,
            });
        }

        const userId = authenticatedUser.userId;
        const employeeId = authenticatedUser.employeeId;

        const existing = await tx.user_favorite_menus.findMany({
            where: {
                user_id: userId,
            },
            orderBy: {
                sort_order: "asc",
            },
        });

        const isUnchanged =
            existing.length === favorites.length &&
            existing.every(
                (row, index) =>
                    row.menu_id === favorites[index].menuId &&
                    row.sort_order === favorites[index].sortOrder,
            );

        if (isUnchanged) {
            return {
                availableMenus,
                favorites,
            };
        }

        const existingMap = new Map(
            existing.map(row => [row.menu_id, row]),
        );
        const now = new Date();

        // 순번 교환 시 UNIQUE(user_id, sort_order) 충돌 방지
        await tx.user_favorite_menus.deleteMany({
            where: {
                user_id: userId,
            },
        });

        if (favorites.length > 0) {
            await tx.user_favorite_menus.createMany({
                data: favorites.map(menu => {
                    const previous = existingMap.get(menu.menuId);
                    const orderChanged = previous !== undefined &&
                        previous.sort_order !== menu.sortOrder;

                    return {
                        user_id: userId,
                        menu_id: menu.menuId,
                        sort_order: menu.sortOrder,
                        create_user: previous
                            ? previous.create_user
                            : employeeId,
                        create_dt: previous
                            ? previous.create_dt
                            : now,
                        update_user: orderChanged
                            ? employeeId
                            : previous?.update_user ?? null,
                        update_dt: orderChanged
                            ? now
                            : previous?.update_dt ?? null,
                    };
                }),
            });
        }

        return {
            availableMenus,
            favorites,
        };
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetFavoriteMenus = withServiceLogging(
    "FAVORITE_MENUS",
    "getFavoriteMenus",
    getFavoriteMenus
);
export { tracedGetFavoriteMenus as getFavoriteMenus };

const tracedSaveFavoriteMenus = withServiceLogging(
    "FAVORITE_MENUS",
    "saveFavoriteMenus",
    saveFavoriteMenus
);
export { tracedSaveFavoriteMenus as saveFavoriteMenus };
