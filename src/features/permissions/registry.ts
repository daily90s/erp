/**
 * 메뉴 상세 기능 권한 정의 타입
 */
export type PermissionDefinition = {
    code: string;
    name: string;
    description?: string;
    sortOrder: number;
};

/**
 * 메뉴 정의 타입
 *
 * menuPath가 null인 경우 상위 메뉴 그룹을 의미합니다.
 * parentMenuCode가 null인 경우 최상위 메뉴를 의미합니다.
 */
export type MenuDefinition = {
    menuCode: string;
    menuName: string;
    menuPath: string | null;
    parentMenuCode: string | null;
    menuIcon: string;
    sortOrder: number;
    permissions: PermissionDefinition[];
};

/**
 * ERP 메뉴 및 상세 기능 권한 등록 목록
 *
 * - 상위 메뉴는 하위 메뉴보다 먼저 정의합니다.
 * - 메뉴 코드와 기능 권한 코드는 고유해야 합니다.
 * - 실제 구현된 메뉴 및 기능만 등록합니다.
 * - 기존 DB의 관리자 설정은 자동 등록 시 유지합니다.
 */
export const MENU_REGISTRY: MenuDefinition[] = [

    // ==================================================
    // 대시보드
    // ==================================================
    {
        menuCode: "DASHBOARD",
        menuName: "대시보드",
        menuPath: "/",
        parentMenuCode: null,
        menuIcon: "House",
        sortOrder: 10,
        permissions: [
            {
                code: "DASHBOARD_READ",
                name: "조회",
                description: "대시보드 조회",
                sortOrder: 10,
            },
        ],
    },

    // ==================================================
    // 인사 관리
    // ==================================================
    {
        menuCode: "HR",
        menuName: "인사 관리",
        menuPath: null,
        parentMenuCode: null,
        menuIcon: "Users",
        sortOrder: 20,
        permissions: [],
    },
    {
        menuCode: "EMPLOYEE",
        menuName: "사원 관리",
        menuPath: "/employees",
        parentMenuCode: "HR",
        menuIcon: "UserRound",
        sortOrder: 10,
        permissions: [
            {
                code: "EMPLOYEE_READ_ALL",
                name: "조회",
                description: "전체 사원 정보 조회",
                sortOrder: 10,
            },
            {
                code: "EMPLOYEE_CREATE",
                name: "등록",
                description: "신규 사원 등록",
                sortOrder: 20,
            },
            {
                code: "EMPLOYEE_UPDATE_ALL",
                name: "수정",
                description: "사원 정보 수정",
                sortOrder: 30,
            },
            {
                code: "EMPLOYEE_DELETE",
                name: "삭제",
                description: "사원 정보 삭제",
                sortOrder: 40,
            },
        ],
    },

    // ==================================================
    // 조직 관리
    // ==================================================
    {
        menuCode: "ORGANIZATION",
        menuName: "조직 관리",
        menuPath: null,
        parentMenuCode: null,
        menuIcon: "Building2",
        sortOrder: 30,
        permissions: [],
    },
    {
        menuCode: "DEPARTMENT",
        menuName: "부서 관리",
        menuPath: "/departments",
        parentMenuCode: "ORGANIZATION",
        menuIcon: "Building2",
        sortOrder: 10,
        permissions: [
            {
                code: "DEPARTMENT_READ",
                name: "조회",
                description: "부서 정보 조회",
                sortOrder: 10,
            },
            {
                code: "DEPARTMENT_CREATE",
                name: "등록",
                description: "신규 부서 등록",
                sortOrder: 20,
            },
            {
                code: "DEPARTMENT_UPDATE",
                name: "수정",
                description: "부서 정보 수정",
                sortOrder: 30,
            },
            {
                code: "DEPARTMENT_DELETE",
                name: "삭제",
                description: "부서 정보 삭제",
                sortOrder: 40,
            },
        ],
    },

    // ==================================================
    // 시스템 관리
    // ==================================================
    {
        menuCode: "SYSTEM",
        menuName: "시스템 관리",
        menuPath: null,
        parentMenuCode: null,
        menuIcon: "ShieldCheck",
        sortOrder: 40,
        permissions: [],
    },
    {
        menuCode: "USER",
        menuName: "사용자 관리",
        menuPath: "/users",
        parentMenuCode: "SYSTEM",
        menuIcon: "UserRound",
        sortOrder: 10,
        permissions: [
            {
                code: "USER_READ",
                name: "조회",
                description: "사용자 계정 정보 조회",
                sortOrder: 10,
            },
            {
                code: "USER_CREATE",
                name: "등록",
                description: "신규 사용자 계정 등록",
                sortOrder: 20,
            },
            {
                code: "USER_UPDATE",
                name: "수정",
                description: "사용자 계정 활성화 및 비활성화",
                sortOrder: 30,
            },
            {
                code: "USER_ROLE_ASSIGN",
                name: "권한 부여",
                description: "사용자에게 권한 부여",
                sortOrder: 40,
            },
            {
                code: "USER_ROLE_REMOVE",
                name: "권한 해제",
                description: "사용자에게 부여된 권한 해제",
                sortOrder: 50,
            },
        ],
    },
    {
        menuCode: "ROLE",
        menuName: "권한 관리",
        menuPath: "/roles",
        parentMenuCode: "SYSTEM",
        menuIcon: "ShieldCheck",
        sortOrder: 20,
        permissions: [
            {
                code: "ROLE_READ",
                name: "조회",
                description: "권한 정보 조회",
                sortOrder: 10,
            },
            {
                code: "ROLE_CREATE",
                name: "등록",
                description: "신규 권한 등록",
                sortOrder: 20,
            },
            {
                code: "ROLE_UPDATE",
                name: "수정",
                description: "권한 정보 수정",
                sortOrder: 30,
            },
            {
                code: "ROLE_DELETE",
                name: "삭제",
                description: "권한 정보 삭제",
                sortOrder: 40,
            },
        ],
    },
];

/**
 * 기본 USER 권한 초기 등록 대상
 *
 * 모든 사용자에게 공통으로 제공할 메뉴 및 기능입니다.
 * 실제 구현되지 않은 기능은 포함하지 않습니다.
 */
export const DEFAULT_USER_ACCESS = {
    menuCodes: [
        "DASHBOARD",
    ],
    permissionCodes: [
        "DASHBOARD_READ",
    ],
};

