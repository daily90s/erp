/**
 * 상세 권한 설정 화면 구분
 */
export type PermissionConfigurationMode =
    | "ROLE"
    | "USER";

/**
 * 역할 목록 정보
 */
export interface PermissionRoleItem {

    roleId: number;

    roleCode: string;

    roleName: string;

    isSystem: boolean;

    useYn: string;
}

/**
 * 사용자 목록 정보
 */
export interface PermissionUserItem {

    userId: number;

    loginId: string;

    employeeId: number;

    employeeNumber: string;

    employeeName: string;

    departmentName: string | null;

    roles: PermissionRoleItem[];

    overrideEnabled: boolean;
}

/**
 * 상세 권한 설정 대상 메뉴
 *
 * 메뉴 계층 구조를 표현하기 위해
 * children에 하위 메뉴를 포함합니다.
 */
export interface PermissionConfigurationMenu {

    menuId: number;

    parentMenuId: number | null;

    menuCode: string;

    menuName: string;

    menuPath: string | null;

    menuIcon: string | null;

    sortOrder: number;

    children: PermissionConfigurationMenu[];
}

/**
 * 메뉴별 상세 기능 권한 정보
 */
export interface PermissionConfigurationItem {

    permissionId: number;

    menuId: number;

    permissionCode: string;

    permissionName: string;

    permissionDescription: string | null;

    securityLevel: string | null;

    sortOrder: number;

    /**
     * 역할을 통해 적용되는 기본 권한
     */
    defaultAllowed: boolean;

    /**
     * 현재 적용된 최종 권한
     */
    isAllowed: boolean;

    /**
     * 직접 부여된 역할 권한 여부
     */
    directlyAssigned: boolean;

    /**
     * 상속받은 역할 권한 여부
     */
    inherited: boolean;

    /**
     * 사용자별 예외 권한
     *
     * true  : 예외 허용
     * false : 예외 차단
     * null  : 역할 기본 권한 적용
     */
    overrideAllowed: boolean | null;
}

/**
 * 역할별 상세 권한 설정 조회 결과
 */
export interface RolePermissionConfiguration {

    role: PermissionRoleItem;

    menus: PermissionConfigurationMenu[];

    permissions: PermissionConfigurationItem[];
}

/**
 * 사용자별 예외 권한 설정 조회 결과
 */
export interface UserPermissionConfiguration {

    user: PermissionUserItem;

    overrideEnabled: boolean;

    menus: PermissionConfigurationMenu[];

    permissions: PermissionConfigurationItem[];
}

/**
 * 상세 기능 권한 변경 정보
 */
export interface PermissionConfigurationChange {

    permissionId: number;

    isAllowed: boolean;
}

/**
 * 역할별 상세 권한 저장 요청
 *
 * 변경된 상세 기능 권한만 전달합니다.
 */
export interface SaveRolePermissionsRequest {

    changes: PermissionConfigurationChange[];
}

/**
 * 사용자별 예외 권한 저장 요청
 *
 * overrideEnabled가 false인 경우
 * 해당 사용자의 모든 예외 권한을 삭제합니다.
 *
 * overrideEnabled가 true인 경우
 * 변경된 상세 기능 권한을 반영합니다.
 */
export interface SaveUserPermissionsRequest {

    overrideEnabled: boolean;

    changes: PermissionConfigurationChange[];
}

/**
 * 상세 권한 저장 결과
 */
export interface PermissionConfigurationSaveResult {

    changedCount: number;

    affectedUserIds: number[];
}

/**
 * 사용자별 예외 권한 저장 결과
 */
export interface UserPermissionConfigurationSaveResult
    extends PermissionConfigurationSaveResult {

    overrideEnabled: boolean;
}