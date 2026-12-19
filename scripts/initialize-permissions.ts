import { incrementAuthCacheVersion } from "../src/lib/redis/cache-version";
import { prisma } from "../src/lib/database/prisma";
import { lockAdminRole } from "../src/lib/database/db-lock";

import {
    GENERAL_PERMISSION_CODES,
} from "../src/features/menus/policy";

/**
 * 상세 권한 보안 등급
 */
type SecurityLevel =
    | "GENERAL"
    | "PERSONAL"
    | "RESTRICTED";

/**
 * 초기 상세 권한 정의
 */
interface PermissionDefinition {
    code: string;
    name: string;
    description: string;
    sortOrder: number;
    securityLevel?: SecurityLevel;
}

/**
 * 초기 메뉴 정의
 */
interface MenuDefinition {
    menuCode: string;
    menuName: string;
    menuPath: string | null;
    parentMenuCode: string | null;
    menuIcon: string;
    sortOrder: number;
    permissions: PermissionDefinition[];
}

/**
 * ERP 초기 메뉴 및 상세 권한 데이터
 *
 * - 상위 메뉴부터 순차적으로 등록
 * - 기존 메뉴 및 상세 권한 설정 유지
 * - 존재하지 않는 데이터만 신규 등록
 * - 서버 시작 시 자동 실행하지 않음
 */
const INITIAL_MENUS: MenuDefinition[] = [

    // ==================================================
    // 홈
    // ==================================================
    {
        menuCode: "DASHBOARD",
        menuName: "홈",
        menuPath: "/",
        parentMenuCode: null,
        menuIcon: "House",
        sortOrder: 10,
        permissions: [
            {
                code: "DASHBOARD_READ",
                name: "조회",
                description: "홈 조회",
                sortOrder: 10,
                securityLevel: "GENERAL",
            },
            {
                code: "DASHBOARD_SYSTEM_STATUS_READ",
                name: "시스템 상태 조회",
                description: "시스템 연결 상태 조회",
                sortOrder: 20,
            },
        ],
    },

    // ==================================================
    // 일정 관리
    // ==================================================
    {
        menuCode: "SCHEDULE",
        menuName: "일정 관리",
        menuPath: "/schedules",
        parentMenuCode: null,
        menuIcon: "CalendarDays",
        sortOrder: 15,
        permissions: [
            {
                code: "SCHEDULE_ACCESS",
                name: "기본 일정 관리",
                description: "개인 및 부서 일정 관리와 전사 일정 조회",
                sortOrder: 10,
            },
            {
                code: "SCHEDULE_COMPANY_MANAGE",
                name: "전사 일정 관리",
                description: "전사 일정 등록 및 본인 일정 수정·삭제",
                sortOrder: 20,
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

    // ==================================================
    // 권한 관리
    // ==================================================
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
            {
                code: "ROLE_UPDATE_STATUS",
                name: "상태 변경",
                description: "업무 권한 활성화 및 비활성화",
                sortOrder: 50,
            },
            {
                code: "ROLE_UPDATE_INHERITANCE",
                name: "상속 설정",
                description: "업무 권한 상속 관계 추가 및 해제",
                sortOrder: 60,
            },
        ],
    },

    // ==================================================
    // 메뉴 관리
    // ==================================================
    {
        menuCode: "MENU",
        menuName: "메뉴 관리",
        menuPath: "/menus",
        parentMenuCode: "SYSTEM",
        menuIcon: "FolderTree",
        sortOrder: 30,
        permissions: [
            {
                code: "MENU_READ",
                name: "조회",
                description: "메뉴 정보 조회",
                sortOrder: 10,
                securityLevel: "RESTRICTED",
            },
            {
                code: "MENU_CREATE",
                name: "등록",
                description: "신규 메뉴 등록",
                sortOrder: 20,
            },
            {
                code: "MENU_UPDATE",
                name: "수정",
                description: "메뉴 기본 정보 수정",
                sortOrder: 30,
            },
            {
                code: "MENU_UPDATE_STATUS",
                name: "상태 변경",
                description: "메뉴 활성화 및 비활성화",
                sortOrder: 40,
            },
        ],
    },
];

/**
 * 기본 USER 역할에 부여할 일정 관리 상세 권한
 *
 * 전사 일정 관리 권한은 별도로 부여한다.
 */
const DEFAULT_USER_SCHEDULE_PERMISSION_CODES = [
    "SCHEDULE_ACCESS",
] as const;

/**
 * 기존 사용자 관리 메뉴에서
 * 사용자 권한 관리 메뉴로 이전할 상세 권한
 */
const USER_ROLE_MIGRATION_CODES = new Set([
    "USER_ROLE_ASSIGN",
    "USER_ROLE_REMOVE",
]);

/**
 * ERP 메뉴 및 상세 권한 초기화
 */
async function initializePermissions() {

    console.log(
        "[INIT] 메뉴 및 상세 권한 초기화 시작"
    );

    const result = await prisma.$transaction(
        async (tx) => {

            /**
             * 공통 권한 변경 Lock 획득
             */
            await lockAdminRole(tx);

            const menuIds = new Map<string, number>();

            const createdMenus: string[] = [];

            const createdPermissions: string[] = [];

            const migratedPermissions: string[] = [];

            /**
             * 1. 메뉴 초기 등록
             */
            for (const definition of INITIAL_MENUS) {

                let parentMenuId: number | null = null;

                if (definition.parentMenuCode !== null) {

                    const parentId = menuIds.get(
                        definition.parentMenuCode
                    );

                    if (parentId === undefined) {
                        throw new Error(
                            `상위 메뉴를 찾을 수 없습니다: ${definition.parentMenuCode}`
                        );
                    }

                    parentMenuId = parentId;
                }

                const existingMenu =
                    await tx.menus.findUnique({
                        where: {
                            menu_code: definition.menuCode,
                        },
                        select: {
                            menu_id: true,
                        },
                    });

                /**
                 * 기존 메뉴는 관리자 설정을 유지합니다.
                 */
                if (existingMenu) {

                    menuIds.set(
                        definition.menuCode,
                        existingMenu.menu_id
                    );

                    continue;
                }

                /**
                 * 신규 메뉴명 중복 검사
                 *
                 * 최상위 메뉴의 NULL parent도 검사합니다.
                 */
                const duplicateName =
                    await tx.menus.findFirst({
                        where: {
                            parent_menu_id: parentMenuId,
                            menu_name: definition.menuName,
                        },
                        select: {
                            menu_id: true,
                        },
                    });

                if (duplicateName) {
                    throw new Error(
                        `메뉴명이 중복됩니다: ${definition.menuName}`
                    );
                }

                /**
                 * 신규 메뉴 경로 중복 검사
                 */
                if (definition.menuPath !== null) {

                    const duplicatePath =
                        await tx.menus.findFirst({
                            where: {
                                menu_path: definition.menuPath,
                            },
                            select: {
                                menu_id: true,
                            },
                        });

                    if (duplicatePath) {
                        throw new Error(
                            `메뉴 경로가 중복됩니다: ${definition.menuPath}`
                        );
                    }
                }

                const createdMenu =
                    await tx.menus.create({
                        data: {
                            parent_menu_id: parentMenuId,
                            menu_code: definition.menuCode,
                            menu_name: definition.menuName,
                            menu_path: definition.menuPath,
                            menu_icon: definition.menuIcon,
                            sort_order: definition.sortOrder,
                            use_yn: "Y",
                        },
                        select: {
                            menu_id: true,
                        },
                    });

                menuIds.set(
                    definition.menuCode,
                    createdMenu.menu_id
                );

                createdMenus.push(
                    definition.menuCode
                );
            }

            /**
             * 2. 상세 권한 초기 등록
             */
            for (const definition of INITIAL_MENUS) {

                const menuId = menuIds.get(
                    definition.menuCode
                );

                if (menuId === undefined) {
                    throw new Error(
                        `메뉴를 찾을 수 없습니다: ${definition.menuCode}`
                    );
                }

                for (const permission of definition.permissions) {

                    const existingPermission =
                        await tx.permissions.findUnique({
                            where: {
                                permission_code: permission.code,
                            },
                            select: {
                                permission_id: true,
                                menu_id: true,
                            },
                        });

                    /**
                     * 기존 상세 권한 처리
                     */
                    if (existingPermission) {

                        /**
                         * 동일 메뉴에 연결되어 있으면
                         * 기존 관리자 설정 유지
                         */
                        if (
                            existingPermission.menu_id === menuId
                        ) {
                            continue;
                        }

                        /**
                         * 이전 PR의 사용자 권한 관리 메뉴 분리 반영
                         *
                         * USER_ROLE_ASSIGN
                         * USER_ROLE_REMOVE
                         *
                         * 기존 permission_id 및 역할 매핑 유지
                         */
                        const canMigrateUserRolePermission =
                            definition.menuCode ===
                            "USER_ROLE_MANAGEMENT" &&
                            USER_ROLE_MIGRATION_CODES.has(
                                permission.code
                            ) &&
                            existingPermission.menu_id ===
                            menuIds.get("USER");

                        if (canMigrateUserRolePermission) {

                            await tx.permissions.update({
                                where: {
                                    permission_id:
                                    existingPermission.permission_id,
                                },
                                data: {
                                    menu_id: menuId,
                                    update_dt: new Date(),
                                },
                            });

                            migratedPermissions.push(
                                permission.code
                            );

                            continue;
                        }

                        /**
                         * 그 외 예상하지 못한 메뉴 연결 불일치
                         */
                        throw new Error(
                            `상세 권한의 메뉴 연결이 일치하지 않습니다: ${permission.code}`
                        );
                    }

                    /**
                     * 신규 상세 권한 등록
                     */
                    await tx.permissions.create({
                        data: {
                            menu_id: menuId,
                            permission_code: permission.code,
                            permission_name: permission.name,
                            permission_description:
                            permission.description,
                            security_level:
                                permission.securityLevel ?? null,
                            sort_order: permission.sortOrder,
                            use_yn: "Y",
                        },
                    });

                    createdPermissions.push(
                        permission.code
                    );
                }
            }

            /**
             * 3. 기본 USER 시스템 권한 확인
             */
            const userRole =
                await tx.roles.findUnique({
                    where: {
                        role_code: "USER",
                    },
                    select: {
                        role_id: true,
                        is_system: true,
                        use_yn: true,
                    },
                });

            if (
                !userRole ||
                !userRole.is_system ||
                userRole.use_yn !== "Y"
            ) {
                throw new Error(
                    "활성 상태의 USER 시스템 권한이 존재하지 않습니다."
                );
            }

            // 기본 USER 매핑의 추가 여부를 확인하기 위해 변경 전 개수를 보관합니다.
            // 초기화 작업은 역할 매핑을 삭제하지 않고 신규 매핑만 추가합니다.
            const previousMenuMappingCount = await tx.role_menus.count({
                where: { role_id: userRole.role_id },
            });

            const previousPermissionMappingCount = await tx.role_permissions.count({
                where: { role_id: userRole.role_id },
            });

            /**
             * 4. 기본 대시보드 메뉴 접근 권한 등록
             */
            const dashboardMenuId =
                menuIds.get("DASHBOARD");

            if (dashboardMenuId === undefined) {
                throw new Error(
                    "대시보드 메뉴를 찾을 수 없습니다."
                );
            }

            await tx.role_menus.upsert({
                where: {
                    role_id_menu_id: {
                        role_id: userRole.role_id,
                        menu_id: dashboardMenuId,
                    },
                },
                update: {},
                create: {
                    role_id: userRole.role_id,
                    menu_id: dashboardMenuId,
                },
            });

            /**
             * 5. 기본 USER 상세 조회 권한 등록
             *
             * DB의 GENERAL 등급과
             * 서버 허용 목록을 모두 만족해야 합니다.
             */
            const generalPermissions =
                await tx.permissions.findMany({
                    where: {
                        security_level: "GENERAL",
                        permission_code: {
                            in: Array.from(
                                GENERAL_PERMISSION_CODES
                            ),
                        },
                    },
                    select: {
                        permission_id: true,
                        permission_code: true,
                    },
                });

            for (const permission of generalPermissions) {

                await tx.role_permissions.upsert({
                    where: {
                        role_id_permission_id: {
                            role_id: userRole.role_id,
                            permission_id:
                            permission.permission_id,
                        },
                    },
                    update: {},
                    create: {
                        role_id: userRole.role_id,
                        permission_id:
                        permission.permission_id,
                    },
                });
            }

            /**
             * 기본 USER 일정 관리 메뉴 접근 권한 등록
             */
            const scheduleMenuId = menuIds.get("SCHEDULE");

            if (scheduleMenuId === undefined) {
                throw new Error(
                    "일정 관리 메뉴를 찾을 수 없습니다."
                );
            }

            await tx.role_menus.upsert({
                where: {
                    role_id_menu_id: {
                        role_id: userRole.role_id,
                        menu_id: scheduleMenuId,
                    },
                },
                update: {},
                create: {
                    role_id: userRole.role_id,
                    menu_id: scheduleMenuId,
                },
            });

            /**
             * 기본 USER 일정 관리 상세 권한 등록
             */
            const schedulePermissions =
                await tx.permissions.findMany({
                    where: {
                        menu_id: scheduleMenuId,
                        permission_code: {
                            in: [
                                ...DEFAULT_USER_SCHEDULE_PERMISSION_CODES,
                            ],
                        },
                    },
                    select: {
                        permission_id: true,
                        permission_code: true,
                    },
                });

            if (
                schedulePermissions.length !==
                DEFAULT_USER_SCHEDULE_PERMISSION_CODES.length
            ) {
                throw new Error(
                    "기본 일정 관리 상세 권한이 누락되었습니다."
                );
            }

            for (const permission of schedulePermissions) {

                await tx.role_permissions.upsert({
                    where: {
                        role_id_permission_id: {
                            role_id: userRole.role_id,
                            permission_id:
                            permission.permission_id,
                        },
                    },
                    update: {},
                    create: {
                        role_id: userRole.role_id,
                        permission_id:
                        permission.permission_id,
                    },
                });
            }

            /**
             * 기존 역할 및 권한 매핑은 삭제하지 않습니다.
             *
             * 보안 등급 변경에 따른 USER 자동 부여 및 해제는
             * 상세 권한 관리 기능에서 처리합니다.
             */

            const menuMappingCount = await tx.role_menus.count({
                where: { role_id: userRole.role_id },
            });

            const permissionMappingCount = await tx.role_permissions.count({
                where: { role_id: userRole.role_id },
            });

            // 메뉴, 상세 권한 및 역할 매핑에 실제 변경이 발생할 때만 버전을 증가시킵니다.
            if (
                createdMenus.length > 0 ||
                createdPermissions.length > 0 ||
                migratedPermissions.length > 0 ||
                previousMenuMappingCount !== menuMappingCount ||
                previousPermissionMappingCount !== permissionMappingCount
            ) {
                await incrementAuthCacheVersion(tx);
            }

            /**
             * 6. 초기화 결과 조회
             */
            const menuCount =
                await tx.menus.count();

            const permissionCount =
                await tx.permissions.count();

            return {
                createdMenus,
                createdPermissions,
                migratedPermissions,
                menuCount,
                permissionCount,
                generalPermissionCount:
                generalPermissions.length,
            };
        },
        {
            maxWait: 10_000,
            timeout: 30_000,
        }
    );

    /**
     * 트랜잭션 성공 이후 결과 출력
     */
    console.log(
        "[INIT] 신규 메뉴:",
        result.createdMenus
    );

    console.log(
        "[INIT] 신규 상세 권한:",
        result.createdPermissions
    );

    console.log(
        "[INIT] 메뉴 연결 변경:",
        result.migratedPermissions
    );

    console.log(
        "[INIT] 전체 메뉴 수:",
        result.menuCount
    );

    console.log(
        "[INIT] 전체 상세 권한 수:",
        result.permissionCount
    );

    console.log(
        "[INIT] 기본 USER 상세 조회 권한 수:",
        result.generalPermissionCount
    );

    console.log(
        "[INIT] 메뉴 및 상세 권한 초기화 완료"
    );
}

/**
 * 초기화 스크립트 실행
 */
async function main() {

    try {

        /**
         * 현재 메뉴 체계 보호
         *
         * 기존 SYS 메뉴 체계에서는 구 SYSTEM/USER/ROLE 정의로
         * 초기화하여 메뉴 및 권한 체계가 혼재하지 않도록 차단합니다.
         */
        if (
            await prisma.menus.findFirst({
                where: {
                    menu_code: {
                        in: ["SYS", "SYS_USER", "SYS_MENU", "HR_EMPLOYEE"],
                    },
                },
            })
        ) {
            throw new Error(
                "현재 SYS 메뉴 체계에서는 구 권한 초기화 스크립트를 실행할 수 없습니다. 공통코드는 db:init-common-codes를 사용해 주세요."
            );
        }
        await initializePermissions();

    } catch (error) {

        console.error(
            "[INIT] 초기화 실패:",
            error
        );

        process.exitCode = 1;

    } finally {

        await prisma.$disconnect();
    }
}

void main();
