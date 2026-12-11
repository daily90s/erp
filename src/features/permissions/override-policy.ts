import {
    PROTECTED_MENU_CODES,
    isMenuAvailable,
} from "@/features/menus/policy";

/**
 * 상세 권한 설정에 필요한 메뉴 정보
 */
export type PermissionMenuItem = {
    menu_id: number;
    parent_menu_id: number | null;
    menu_code: string;
    menu_path: string | null;
    use_yn: string;
};

/**
 * 시스템 메뉴 및 하위 메뉴 여부 확인
 *
 * 현재 메뉴부터 최상위 메뉴까지 탐색합니다.
 *
 * 시스템 메뉴에 속하는 모든 하위 메뉴는
 * 상세 권한 및 사용자별 예외 권한 설정에서 제외합니다.
 */
export function isProtectedPermissionMenu(
    menuId: number,
    menuMap: ReadonlyMap<number, PermissionMenuItem>
): boolean {

    const visited = new Set<number>();

    let currentId: number | null = menuId;

    while (currentId !== null) {

        if (visited.has(currentId)) {
            return true;
        }

        visited.add(currentId);

        const menu = menuMap.get(currentId);

        if (!menu) {
            return true;
        }

        if (
            PROTECTED_MENU_CODES.has(
                menu.menu_code
            )
        ) {
            return true;
        }

        currentId = menu.parent_menu_id;
    }

    return false;
}

/**
 * 상세 기능 권한을 설정할 수 있는 메뉴인지 확인
 *
 * - 실제 화면 경로가 존재해야 함
 * - 메뉴 및 상위 메뉴가 활성 상태여야 함
 * - 메뉴 접근 권한이 있어야 함
 * - 시스템 메뉴 및 하위 메뉴가 아니어야 함
 */
export function isPermissionMenuConfigurable(
    menuId: number,
    menuMap: ReadonlyMap<number, PermissionMenuItem>,
    accessibleMenuIds: ReadonlySet<number>
): boolean {

    const menu = menuMap.get(menuId);

    if (!menu || !menu.menu_path) {
        return false;
    }

    if (!accessibleMenuIds.has(menuId)) {
        return false;
    }

    if (!isMenuAvailable(menuId, menuMap)) {
        return false;
    }

    if (
        isProtectedPermissionMenu(
            menuId,
            menuMap
        )
    ) {
        return false;
    }

    return true;
}

/**
 * 상세 기능 권한 설정 대상 메뉴 ID 목록 반환
 */
export function getConfigurablePermissionMenuIds(
    menus: PermissionMenuItem[],
    accessibleMenuIds: ReadonlySet<number>
): number[] {

    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    return menus
        .filter((menu) =>
            isPermissionMenuConfigurable(
                menu.menu_id,
                menuMap,
                accessibleMenuIds
            )
        )
        .map((menu) => menu.menu_id);
}