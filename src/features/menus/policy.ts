/**
 * ADMIN 전용 메뉴 코드
 *
 * - 직접 부여된 활성 ADMIN 시스템 역할만 접근 가능
 * - 일반 역할의 메뉴 접근 권한 설정 대상에서 제외
 * - 사용자별 예외 권한 설정 대상에서 제외
 * - 하위 메뉴에도 ADMIN 전용 정책 적용
 */
export const ADMIN_ONLY_MENU_CODES: ReadonlySet<string> =
    new Set([
        "ADMIN",
        "ADMIN_ACCOUNT",
    ]);

/**
 * 비활성화할 수 없는 시스템 메뉴 코드
 *
 * ADMIN 전용 메뉴도 시스템 보호 대상에 포함합니다.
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
        ...ADMIN_ONLY_MENU_CODES,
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
 * ADMIN 전용 메뉴 여부 확인
 *
 * - 현재 메뉴 코드 확인
 * - 모든 상위 메뉴의 코드 확인
 * - ADMIN 전용 메뉴의 하위 메뉴도 접근 제한
 * - 잘못된 계층 관계 및 순환 참조는 접근 제한
 *
 * 메뉴 활성 상태는 isMenuAvailable()에서
 * 별도로 확인합니다.
 */
export function isAdminOnlyMenu(
    menuId: number,
    menuMap: ReadonlyMap<number, MenuHierarchyItem>
): boolean {
    const visited = new Set<number>();

    let currentId: number | null = menuId;

    while (currentId !== null) {

        // 순환 참조 발생 시 접근 제한
        if (visited.has(currentId)) {
            return true;
        }

        visited.add(currentId);

        const menu = menuMap.get(currentId);

        // 잘못된 메뉴 계층은 접근 제한
        if (!menu) {
            return true;
        }

        // 현재 메뉴 또는 상위 메뉴의 ADMIN 전용 여부 확인
        if (ADMIN_ONLY_MENU_CODES.has(menu.menu_code)) {
            return true;
        }

        currentId = menu.parent_menu_id;
    }

    return false;
}

/**
 * ADMIN 전용 메뉴 ID 목록 조회
 *
 * - ADMIN 전용 메뉴 포함
 * - ADMIN 전용 메뉴의 모든 하위 메뉴 포함
 * - 메뉴 활성 및 비활성 상태와 관계없이 산출
 *
 * 유효 권한 산정 및 권한 설정 대상 제한에
 * 공통으로 사용합니다.
 */
export function getAdminOnlyMenuIds(
    menus: MenuHierarchyItem[]
): Set<number> {
    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    const adminOnlyMenuIds = new Set<number>();

    for (const menu of menus) {

        if (
            isAdminOnlyMenu(
                menu.menu_id,
                menuMap
            )
        ) {
            adminOnlyMenuIds.add(menu.menu_id);
        }
    }

    return adminOnlyMenuIds;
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