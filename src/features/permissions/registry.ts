import type { SecurityLevel } from "./types";

/**
 * 메뉴 상세 기능 권한 정의 타입
 */
export type PermissionDefinition = {
    code: string;
    name: string;
    description?: string;
    sortOrder: number;

    // 조회 권한 보안 등급
    // 미지정 시 기본 USER 자동 부여 대상에서 제외
    securityLevel?: SecurityLevel;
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
                securityLevel: "GENERAL",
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
                code: "EMPLOYEE_READ_BASIC",
                name: "기본 조회",
                description: "일반 사원 정보 조회",
                sortOrder: 5,
                securityLevel: "GENERAL",
            },
            {
                code: "EMPLOYEE_READ_ALL",
                name: "전체 조회",
                description: "개인정보를 포함한 전체 사원 정보 조회",
                sortOrder: 10,
                securityLevel: "PERSONAL",
            },
            {
                code: "EMPLOYEE_CREATE",
                name: "등록",
                description: "신규 사원 등록",
                sortOrder: 20,
            },
            {
                code: "EMPLOYEE_UPDATE_BASIC",
                name: "기본 수정",
                description: "개인정보를 제외한 기본 사원 정보 수정",
                sortOrder: 25,
            },
            {
                code: "EMPLOYEE_UPDATE_ALL",
                name: "전체 수정",
                description: "개인정보를 포함한 전체 사원 정보 수정",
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
                securityLevel: "GENERAL",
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
                securityLevel: "RESTRICTED",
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
        ],
    },
    // ==================================================
    // 사용자 권한 관리
    // ==================================================
    {
        menuCode: "USER_ROLE_MANAGEMENT",
        menuName: "사용자 권한 관리",
        menuPath: "/user-roles",
        parentMenuCode: "SYSTEM",
        menuIcon: "UserRoundCog",
        sortOrder: 15,
        permissions: [
            {
                code: "USER_ROLE_READ",
                name: "조회",
                description: "사용자별 권한 정보 조회",
                sortOrder: 10,
                securityLevel: "RESTRICTED",
            },
            {
                code: "USER_ROLE_ASSIGN",
                name: "권한 부여",
                description: "사용자에게 권한 부여",
                sortOrder: 20,
            },
            {
                code: "USER_ROLE_REMOVE",
                name: "권한 해제",
                description: "사용자에게 부여된 권한 해제",
                sortOrder: 30,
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
                securityLevel: "RESTRICTED",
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

            // 권한 활성화 및 비활성화
            {
                code: "ROLE_UPDATE_STATUS",
                name: "상태 변경",
                description: "업무 권한 활성화 및 비활성화",
                sortOrder: 50,
            },

            // 업무 권한 간 상속 관계 설정
            {
                code: "ROLE_UPDATE_INHERITANCE",
                name: "상속 설정",
                description: "업무 권한 상속 관계 추가 및 해제",
                sortOrder: 60,
            },
        ],
    },
];

/**
 * 기본 USER 권한 등록 대상
 *
 * - 기본 접근 메뉴는 대시보드만 허용
 * - GENERAL 등급의 조회 권한 자동 추출
 * - 개인정보 및 업무 제한 권한 제외
 * - 보안 등급이 지정되지 않은 권한 제외
 */
export const DEFAULT_USER_ACCESS = {
    menuCodes: [
        "DASHBOARD",
    ],

    permissionCodes: MENU_REGISTRY
        .flatMap((menu) => menu.permissions)
        .filter(
            (permission) =>
                permission.securityLevel === "GENERAL"
        )
        .map((permission) => permission.code),
};

