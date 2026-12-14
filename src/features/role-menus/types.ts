/**
 * 메뉴 접근 권한 관리 대상 역할
 */
export interface RoleMenuRole {

    roleId: number;

    roleCode: string;

    roleName: string;

    isSystem: boolean;

    useYn: string;
}

/**
 * 메뉴 접근 권한 설정 대상 메뉴
 */
export interface RoleMenuItem {

    menuId: number;

    parentMenuId: number | null;

    menuCode: string;

    menuName: string;

    menuPath: string;

    menuIcon: string | null;

    /**
     * 상위 메뉴를 포함한 메뉴 계층 경로
     */
    menuHierarchy: string[];

    sortOrder: number;

    /**
     * 해당 역할에 직접 부여된 메뉴 여부
     */
    directlyAssigned: boolean;

    /**
     * 다른 역할을 통해 상속받은 메뉴 여부
     */
    inherited: boolean;

    /**
     * 최종 메뉴 접근 허용 여부
     */
    isAllowed: boolean;
}

/**
 * 역할별 메뉴 접근 권한 조회 결과
 */
export interface RoleMenuConfiguration {

    role: RoleMenuRole;

    menus: RoleMenuItem[];
}

/**
 * 역할별 메뉴 접근 권한 일괄 저장 요청
 */
export interface SaveRoleMenusRequest {

    /**
     * 조회 시점에 직접 부여된 메뉴 ID 목록
     */
    originalMenuIds: number[];

    /**
     * 저장할 직접 부여 메뉴 ID 목록
     */
    targetMenuIds: number[];
}

/**
 * 역할별 메뉴 접근 권한 저장 결과
 */
export interface SaveRoleMenusResult {

    addedCount: number;

    removedCount: number;

    changedCount: number;

    affectedUserIds: number[];
}