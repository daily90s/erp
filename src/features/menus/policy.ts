/**
 * 시스템 관리 메뉴 루트 코드
 *
 * - SYS 메뉴 및 모든 하위 메뉴에 시스템 관리 정책 적용
 * - 실제 ADMIN 시스템 역할 또는 시스템 관리 부서 소속 사용자 접근 허용
 * - 일반 사용자의 역할 및 예외 권한을 통한 접근 제한
 * - 신규 하위 메뉴에도 동일한 정책 적용
 */
export const SYSTEM_MANAGEMENT_MENU_CODES: ReadonlySet<string> =
    new Set([
        "SYS",
    ]);

/**
 * ADMIN 전용 메뉴 관리 보호 코드
 *
 * - 실제 ADMIN 시스템 역할을 기준으로 관리 보호 정책 적용
 * - 하위 메뉴에도 동일한 관리 보호 정책 적용
 * - 기존 메뉴 관리 및 권한 설정 관련 호출부에서 사용
 *
 * 주의:
 * 시스템 관리 부서 사용자의 메뉴 접근 자체를 제한하는
 * 용도로 사용하지 않습니다.
 *
 * 시스템 관리 메뉴 접근 권한은 별도의
 * 시스템 관리 권한 정책을 기준으로 판단합니다.
 */
export const ADMIN_ONLY_MENU_CODES: ReadonlySet<string> =
    new Set([
        "ADMIN",
        "ADMIN_ACCOUNT",
    ]);

/**
 * 비활성화할 수 없는 시스템 메뉴 코드
 *
 * - 시스템 운영에 필요한 필수 메뉴 보호
 * - ADMIN 전용 관리 보호 메뉴도 시스템 보호 대상에 포함
 */
export const PROTECTED_MENU_CODES: ReadonlySet<string> =
    new Set([
        "SYS",
        "SYS_USER",
        "SYS_MENU_GROUP",
        "SYS_MENU",
        "SYS_MENU_ACCESS",
        // 공통코드 업무 연동을 위한 보호 메뉴
        "SYS_COMMON_CODE",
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
 *
 * - 기존 기본 조회 권한 정책 유지
 * - 시스템 관리 권한과 별도로 관리
 */
export const GENERAL_PERMISSION_CODES: ReadonlySet<string> =
    new Set([
        "DASHBOARD_READ",
        "HR_EMPLOYEE_READ_BASIC",
        "ORG_DEPARTMENT_READ",
    ]);

/**
 * 메뉴 계층 탐색에 필요한 공통 메뉴 정보
 *
 * - 메뉴 ID
 * - 메뉴 코드
 * - 상위 메뉴 ID
 * - 메뉴 사용 여부
 */
type MenuHierarchyItem = {
    menu_id: number;
    menu_code: string;
    parent_menu_id: number | null;
    use_yn: string;
};

/**
 * 메뉴 및 모든 상위 메뉴의 활성 상태 확인
 *
 * - Depth 제한 없음
 * - 비활성 상위 메뉴가 존재하면 접근 불가
 * - 순환 참조 또는 잘못된 계층 관계는 접근 불가
 * - 전달받은 메뉴 Map은 변경하지 않음
 */
export function isMenuAvailable(
    menuId: number,
    menuMap: ReadonlyMap<number, MenuHierarchyItem>
): boolean {
    const visited = new Set<number>();

    let currentId: number | null = menuId;

    while (currentId !== null) {

        // 순환 참조 발생 시 접근 제한
        if (visited.has(currentId)) {
            return false;
        }

        visited.add(currentId);

        const menu = menuMap.get(currentId);

        // 존재하지 않거나 비활성화된 메뉴는 접근 제한
        if (!menu || menu.use_yn !== "Y") {
            return false;
        }

        currentId = menu.parent_menu_id;
    }

    return true;
}

/**
 * 지정된 메뉴 코드 집합에 속하는 메뉴인지 확인
 *
 * - 현재 메뉴 코드 확인
 * - 모든 상위 메뉴의 코드 확인
 * - Depth 제한 없이 상위 메뉴 탐색
 * - 순환 참조 또는 잘못된 계층 관계는 보호 대상으로 처리
 * - 메뉴 활성 상태와 관계없이 계층 관계만 확인
 *
 * 시스템 관리 메뉴 및 ADMIN 전용 관리 보호 메뉴의
 * 계층 탐색 로직을 공통으로 처리합니다.
 *
 * 메뉴 활성 상태는 isMenuAvailable()에서
 * 별도로 확인합니다.
 */
function belongsTo(
    menuId: number,
    menuMap: ReadonlyMap<number, MenuHierarchyItem>,
    codes: ReadonlySet<string>
): boolean {
    const visited = new Set<number>();

    let currentId: number | null = menuId;

    while (currentId !== null) {

        // 순환 참조 발생 시 보호 대상으로 처리
        if (visited.has(currentId)) {
            return true;
        }

        visited.add(currentId);

        const menu = menuMap.get(currentId);

        // 잘못된 메뉴 계층은 보호 대상으로 처리
        if (!menu) {
            return true;
        }

        // 현재 메뉴 또는 상위 메뉴의 코드 확인
        if (codes.has(menu.menu_code)) {
            return true;
        }

        currentId = menu.parent_menu_id;
    }

    return false;
}

/**
 * 시스템 관리 메뉴 여부 확인
 *
 * - 현재 메뉴가 SYS 메뉴인지 확인
 * - 모든 상위 메뉴의 코드 확인
 * - SYS 메뉴의 모든 하위 메뉴에 동일한 정책 적용
 * - 잘못된 계층 관계 및 순환 참조는 보호 대상으로 처리
 *
 * 메뉴 활성 상태는 isMenuAvailable()에서
 * 별도로 확인합니다.
 */
export function isSystemManagementMenu(
    menuId: number,
    menuMap: ReadonlyMap<number, MenuHierarchyItem>
): boolean {
    return belongsTo(
        menuId,
        menuMap,
        SYSTEM_MANAGEMENT_MENU_CODES
    );
}

/**
 * 시스템 관리 메뉴 ID 목록 조회
 *
 * - SYS 루트 메뉴 포함
 * - SYS 메뉴의 모든 하위 메뉴 포함
 * - 메뉴 활성 및 비활성 상태와 관계없이 산출
 *
 * 유효 권한 산정 및 시스템 관리 메뉴 정책 적용에
 * 공통으로 사용합니다.
 */
export function getSystemManagementMenuIds(
    menus: MenuHierarchyItem[]
): Set<number> {
    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    const systemManagementMenuIds = new Set<number>();

    for (const menu of menus) {

        if (
            isSystemManagementMenu(
                menu.menu_id,
                menuMap
            )
        ) {
            systemManagementMenuIds.add(menu.menu_id);
        }
    }

    return systemManagementMenuIds;
}

/**
 * ADMIN 전용 관리 보호 메뉴 여부 확인
 *
 * - 현재 메뉴 코드 확인
 * - 모든 상위 메뉴의 코드 확인
 * - ADMIN 전용 관리 보호 메뉴의 하위 메뉴에도 동일한 정책 적용
 * - 잘못된 계층 관계 및 순환 참조는 보호 대상으로 처리
 *
 * 기존 ADMIN 전용 메뉴의 관리 보호 정책을 유지합니다.
 *
 * 시스템 관리 부서 사용자의 메뉴 접근 여부는
 * 별도의 시스템 관리 권한 정책에서 판단합니다.
 *
 * 메뉴 활성 상태는 isMenuAvailable()에서
 * 별도로 확인합니다.
 */
export function isAdminOnlyMenu(
    menuId: number,
    menuMap: ReadonlyMap<number, MenuHierarchyItem>
): boolean {
    return belongsTo(
        menuId,
        menuMap,
        ADMIN_ONLY_MENU_CODES
    );
}

/**
 * ADMIN 전용 관리 보호 메뉴 ID 목록 조회
 *
 * - ADMIN 전용 관리 보호 메뉴 포함
 * - 해당 메뉴의 모든 하위 메뉴 포함
 * - 메뉴 활성 및 비활성 상태와 관계없이 산출
 *
 * 기존 메뉴 관리 및 권한 설정 대상 제한에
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
 *
 * - PROTECTED_MENU_CODES에 정의된 메뉴 보호
 * - 보호 대상 메뉴의 모든 상위 메뉴 보호
 * - 상위 메뉴 변경으로 인한 시스템 메뉴 접근 제한 방지
 * - 메뉴 활성 및 비활성 상태와 관계없이 산출
 * - 순환 참조 발생 시 탐색 종료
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
