/**
 * 비활성화할 수 없는 시스템 메뉴 코드
 */
export const PROTECTED_MENU_CODES: ReadonlySet<string> =
    new Set([
        "SYS",
        "SYS_USER",
        "SYS_MENU",
        "SYS_PERMISSION",
        "SYS_PERMISSION_BUSINESS",
        "SYS_PERMISSION_DETAIL",
        "SYS_PERMISSION_USER",
        "SYS_PERMISSION_OVERRIDE",
    ]);

/**
 * GENERAL 등급으로 지정할 수 있는
 * 안전한 기본 조회 권한 목록
 */
export const GENERAL_PERMISSION_CODES: ReadonlySet<string> =
    new Set([
        "DASHBOARD_READ",
        "HR_EMPLOYEE_READ_BASIC",
        "ORG_DEPARTMENT_READ",
    ]);

type MenuHierarchyItem = {
    menu_id: number;
    parent_menu_id: number | null;
    menu_code: string;
    use_yn: string;
};

/**
 * 메뉴 및 모든 상위 메뉴의 활성 상태 확인
 *
 * - Depth 제한 없음
 * - 비활성 상위 메뉴가 존재하면 접근 불가
 * - 순환 참조 또는 잘못된 계층 관계는 접근 불가
 */
export function isMenuAvailable(
    menuId: number,
    menuMap: ReadonlyMap<number, MenuHierarchyItem>
): boolean {
    const visited = new Set<number>();

    let currentId: number | null = menuId;

    while (currentId !== null) {
        if (visited.has(currentId)) {
            return false;
        }

        visited.add(currentId);

        const menu = menuMap.get(currentId);

        if (!menu || menu.use_yn !== "Y") {
            return false;
        }

        currentId = menu.parent_menu_id;
    }

    return true;
}

/**
 * 시스템 메뉴 및 시스템 메뉴의 상위 메뉴 보호
 */
export function getProtectedMenuIds(
    menus: MenuHierarchyItem[]
): Set<number> {
    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    const protectedIds = new Set<number>();

    for (const menu of menus) {
        if (!PROTECTED_MENU_CODES.has(menu.menu_code)) {
            continue;
        }

        const visited = new Set<number>();

        let currentId: number | null = menu.menu_id;

        while (currentId !== null) {
            if (visited.has(currentId)) {
                break;
            }

            visited.add(currentId);
            protectedIds.add(currentId);

            const currentMenu = menuMap.get(currentId);

            if (!currentMenu) {
                break;
            }

            currentId = currentMenu.parent_menu_id;
        }
    }

    return protectedIds;
}