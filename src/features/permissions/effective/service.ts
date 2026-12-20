import { getSystemManagementAccess } from "@/lib/permissions/system-management-policy";
import { prisma } from "@/lib/database/prisma";
import type { SidebarMenu } from "@/features/permissions/effective/types";
import type { Prisma } from "@/generated/prisma/client";

import {
    GENERAL_PERMISSION_CODES,
    PROTECTED_MENU_CODES,
    isMenuAvailable,
    isSystemManagementMenu,
} from "@/features/menus/policy";

import {
    SCHEDULE_PERMISSION_CODES,
} from "@/features/schedules/schedule-policy";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 사용자의 유효 권한 목록 조회
 *
 * - 직접 부여된 권한 조회
 * - 상속받은 권한 조회
 * - 사용 중인 권한만 포함
 * - ADMIN 권한은 직접 부여된 시스템 권한만 인정
 * - ADMIN 권한 상속 차단
 * - 중복 권한 제거
 * - 순환 참조로 인한 무한 탐색 방지
 *
 * @param userId - 사용자 ID
 * @param db - DB 조회 객체 또는 트랜잭션 객체
 * @returns 사용자의 유효 권한 목록
 */
async function getEffectiveRoles(
    userId: number,
    db: Prisma.TransactionClient = prisma
) {

    // 사용자에게 직접 부여된 권한 조회
    const userRoles = await db.user_roles.findMany({
        where: {
            user_id: userId,
        },
        select: {
            role_id: true,
        },
    });

    // 사용 중인 전체 권한 조회
    const roles = await db.roles.findMany({
        where: {
            use_yn: "Y",
        },
        select: {
            role_id: true,
            role_code: true,
            is_system: true,
        },
    });

    // 전체 권한 상속 관계 조회
    const inheritances =
        await db.role_inheritances.findMany({
            select: {
                role_id: true,
                inherited_role_id: true,
            },
        });

    // 권한 ID 기준 조회 Map 구성
    const roleMap = new Map(
        roles.map((role) => [
            role.role_id,
            role,
        ])
    );

    // 권한별 상속 관계 Map 구성
    const inheritanceMap =
        new Map<number, number[]>();

    for (const inheritance of inheritances) {

        const inheritedIds =
            inheritanceMap.get(
                inheritance.role_id
            ) ?? [];

        inheritedIds.push(
            inheritance.inherited_role_id
        );

        inheritanceMap.set(
            inheritance.role_id,
            inheritedIds
        );
    }

    // 유효 권한 ID 저장 및 중복 탐색 방지
    const effectiveRoleIds =
        new Set<number>();

    /**
     * 권한 및 상속 관계 재귀 탐색
     *
     * @param roleId - 탐색할 권한 ID
     * @param isDirect - 직접 부여된 권한 여부
     */
    function collectRole(
        roleId: number,
        isDirect: boolean = false
    ): void {

        const role = roleMap.get(roleId);

        // 비활성 권한 및 이미 탐색한 권한 제외
        if (
            !role ||
            effectiveRoleIds.has(roleId)
        ) {
            return;
        }

        // ADMIN은 직접 부여된 시스템 권한만 인정
        if (
            role.role_code === "ADMIN" &&
            (!isDirect || !role.is_system)
        ) {
            return;
        }

        // 유효 권한 추가
        effectiveRoleIds.add(roleId);

        // 현재 권한이 상속받는 권한 목록 조회
        const inheritedIds =
            inheritanceMap.get(roleId) ?? [];

        // 상속 권한 재귀 탐색
        for (const inheritedId of inheritedIds) {
            collectRole(inheritedId);
        }
    }

    // 직접 부여된 권한부터 상속 관계 탐색
    for (const userRole of userRoles) {
        collectRole(userRole.role_id, true);
    }

    // 최종 유효 권한 목록 반환
    return roles.filter((role) =>
        effectiveRoleIds.has(role.role_id)
    );
}

/**
 * 사용자의 최종 접근 권한 정보
 */
export interface EffectivePermissions {

    // 시스템 관리 영역 접근 가능 여부
    canAccessSystemManagement: boolean;

    // 직접 부여 및 상속된 유효 권한
    roles: string[];

    // 접근 가능한 메뉴 코드
    menus: string[];

    // 메뉴 접근 권한이 반영된 상세 기능 권한
    permissions: string[];

    // 메뉴 접근 권한과 독립적인 기본 조회 권한
    basicReadPermissions: string[];

    // 사이드바 화면 구성용 메뉴 계층
    sidebarMenus: SidebarMenu[];
}

/**
 * 사용자의 유효 메뉴 및 상세 기능 권한 조회
 *
 * - 직접 부여 및 상속 권한 합산
 * - ADMIN은 사용 중인 전체 메뉴 및 기능 허용
 * - 비활성 메뉴 및 하위 메뉴 제외
 * - 접근 가능한 메뉴의 상세 기능만 허용
 * - 기본 조회 권한은 메뉴 접근 권한과 독립적으로 산출
 * - DB의 보안 등급을 기준으로 기본 조회 권한 확인
 * - 사용자별 예외 권한 우선 적용
 * - 예외 허용은 접근 가능한 메뉴에만 적용
 * - 예외 차단은 메뉴 접근 권한 해제 후에도 유지
 * - 시스템 메뉴 및 하위 메뉴의 예외 권한 적용 제외
 *
 * @param userId - 사용자 ID
 * @param db - DB 조회 객체 또는 트랜잭션 객체
 * @returns 사용자의 최종 접근 권한 정보
 */
async function getEffectivePermissions(
    userId: number,
    db: Prisma.TransactionClient = prisma
): Promise<EffectivePermissions> {

    /**
     * 1. 사용자의 유효 권한 조회
     */
    const roles =
        await getEffectiveRoles(userId, db);

    const roleIds =
        roles.map((role) => role.role_id);

    const roleCodes =
        roles.map((role) => role.role_code);

    /**
     * ADMIN 자동 부여와 별개로 적용할 일반 역할
     */
    const nonAdminRoleIds = roles
        .filter((role) => role.role_code !== "ADMIN")
        .map((role) => role.role_id);

    // 실제 ADMIN 및 시스템 관리 부서 정책을 동일한 DB 객체로 확인
    const { isAdmin, canAccessSystemManagement } =
        await getSystemManagementAccess(userId, db);

    if (roleIds.length === 0 && !canAccessSystemManagement) {
        return {
            canAccessSystemManagement: false,
            roles: [],
            menus: [],
            permissions: [],
            basicReadPermissions: [],
            sidebarMenus: [],
        };
    }

    /**
     * 2. 전체 메뉴 조회
     *
     * 활성 및 비활성 메뉴를 모두 조회하여
     * 상위 메뉴 상태까지 확인합니다.
     */
    const menus = await db.menus.findMany({
        select: {
            menu_id: true,
            parent_menu_id: true,
            menu_code: true,
            menu_name: true,
            menu_path: true,
            menu_icon: true,
            sort_order: true,
            use_yn: true,
        },
        orderBy: [
            { sort_order: "asc" },
            { menu_id: "asc" },
        ],
    });

    // 메뉴 ID 기준 조회 Map 구성
    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    /**
     * 3. 사용 가능한 전체 화면 메뉴 ID 산출
     *
     * - 경로가 존재하는 화면 메뉴만 포함
     * - 비활성 메뉴 제외
     * - 비활성 상위 메뉴의 하위 메뉴 제외
     * - 잘못된 메뉴 관계 및 순환 참조 제외
     * - ADMIN 전용 메뉴 및 하위 메뉴는
     *   ADMIN 시스템 권한 보유자에게만 허용
     */
    const availableScreenMenuIds =
        new Set<number>();

    for (const menu of menus) {

        if (
            menu.menu_path &&
            isMenuAvailable(
                menu.menu_id,
                menuMap
            ) &&
            (
                canAccessSystemManagement ||
                !isSystemManagementMenu(
                    menu.menu_id,
                    menuMap
                )
            )
        ) {
            availableScreenMenuIds.add(
                menu.menu_id
            );
        }
    }

    /**
     * 4. 사용자가 접근 가능한 메뉴 ID 산출
     */
    const accessibleMenuIds =
        new Set<number>();

    if (isAdmin) {

        // ADMIN은 사용 가능한 전체 화면 메뉴 허용
        for (
            const menuId of availableScreenMenuIds
            ) {
            accessibleMenuIds.add(menuId);
        }

    } else {

        // 사용자 권한에 연결된 메뉴 조회
        const roleMenus =
            await db.role_menus.findMany({
                where: {
                    role_id: {
                        in: roleIds,
                    },
                },
                select: {
                    menu_id: true,
                },
            });

        // 사용 가능한 화면 메뉴만 포함
        for (const roleMenu of roleMenus) {

            if (
                availableScreenMenuIds.has(
                    roleMenu.menu_id
                )
            ) {
                accessibleMenuIds.add(
                    roleMenu.menu_id
                );
            }
        }
    }

    // 일반 업무 기능은 기존 ROLE 메뉴 연결을 기준으로 산정합니다.
    const roleAccessibleMenuIds = new Set(accessibleMenuIds);
    const systemMenuIds = new Set<number>();
    for (const menuId of availableScreenMenuIds) {
        if (isSystemManagementMenu(menuId, menuMap)) {
            systemMenuIds.add(menuId);
        }
        if (canAccessSystemManagement) {
            accessibleMenuIds.add(menuId);
        }
    }

    // 접근 가능한 메뉴 코드 목록
    const menuCodes = menus
        .filter((menu) =>
            accessibleMenuIds.has(
                menu.menu_id
            )
        )
        .map((menu) => menu.menu_code);

    /**
     * 5. 사이드바에 표시할 메뉴 ID 산출
     *
     * 접근 가능한 화면 메뉴와 해당 메뉴의
     * 모든 상위 메뉴를 포함합니다.
     */
    const sidebarMenuIds =
        new Set<number>();

    for (const menuId of accessibleMenuIds) {

        let currentId: number | null =
            menuId;

        // 현재 메뉴부터 최상위 메뉴까지 탐색
        while (currentId !== null) {

            // 이미 처리한 메뉴는 중복 탐색하지 않음
            if (
                sidebarMenuIds.has(currentId)
            ) {
                break;
            }

            const menu =
                menuMap.get(currentId);

            // 존재하지 않는 메뉴 제외
            if (!menu) {
                break;
            }

            sidebarMenuIds.add(currentId);

            currentId =
                menu.parent_menu_id;
        }
    }

    /**
     * 6. 사이드바 메뉴 객체 Map 구성
     */
    const sidebarMenuMap =
        new Map<number, SidebarMenu>();

    for (const menu of menus) {

        // 접근 가능한 메뉴 및 상위 메뉴만 포함
        if (
            !sidebarMenuIds.has(menu.menu_id)
        ) {
            continue;
        }

        sidebarMenuMap.set(
            menu.menu_id,
            {
                menuId: menu.menu_id,
                menuCode: menu.menu_code,
                menuName: menu.menu_name,

                // 직접 접근 권한이 있는 메뉴만
                // 이동 경로 제공
                menuPath:
                    accessibleMenuIds.has(
                        menu.menu_id
                    )
                        ? menu.menu_path
                        : null,

                menuIcon: menu.menu_icon,
                sortOrder: menu.sort_order,
                children: [],
            }
        );
    }

    /**
     * 7. 상위 및 하위 메뉴 계층 구성
     *
     * 별도의 Depth 제한 없이
     * parent_menu_id 기준으로 계층을 구성합니다.
     */
    const sidebarMenus: SidebarMenu[] = [];

    for (const menu of menus) {

        const sidebarMenu =
            sidebarMenuMap.get(menu.menu_id);

        if (!sidebarMenu) {
            continue;
        }

        // 최상위 메뉴
        if (menu.parent_menu_id === null) {

            sidebarMenus.push(sidebarMenu);

        } else {

            // 상위 메뉴의 하위 메뉴 목록에 추가
            const parentMenu =
                sidebarMenuMap.get(
                    menu.parent_menu_id
                );

            if (parentMenu) {
                parentMenu.children.push(
                    sidebarMenu
                );
            }
        }
    }

    /**
     * 8. 사용 가능한 상세 기능 권한 조회
     *
     * - 메뉴 접근 권한 반영
     * - 비활성 권한 제외
     * - 직접 부여 및 상속 권한 반영
     * - ADMIN은 전체 상세 기능 허용
     * - 전사 일정 관리 권한은 ADMIN 자동 부여 제외
     */
    const permissions = await db.permissions.findMany({
        where: {
            use_yn: "Y",

            ...(isAdmin
                ? {
                    menu_id: {
                        in: Array.from(accessibleMenuIds),
                    },

                    OR: [
                        {
                            permission_code: {
                                not: SCHEDULE_PERMISSION_CODES.COMPANY_MANAGE,
                            },
                        },
                        {
                            permission_code:
                            SCHEDULE_PERMISSION_CODES.COMPANY_MANAGE,

                            role_permissions: {
                                some: {
                                    role_id: {
                                        in: nonAdminRoleIds,
                                    },
                                },
                            },
                        },
                    ],
                }
                : {
                    OR: [
                        {
                            menu_id: {
                                in: Array.from(
                                    roleAccessibleMenuIds,
                                ).filter(
                                    id => !systemMenuIds.has(id),
                                ),
                            },

                            role_permissions: {
                                some: {
                                    role_id: {
                                        in: roleIds,
                                    },
                                },
                            },
                        },

                        ...(canAccessSystemManagement
                            ? [
                                {
                                    menu_id: {
                                        in: Array.from(systemMenuIds),
                                    },
                                },
                            ]
                            : []),
                    ],
                }),
        },

        select: {
            permission_code: true,
        },
    });

    /**
     * 9. 기본 조회 권한 산출
     *
     * - DB의 security_level이 GENERAL인 권한만 허용
     * - 서버의 기본 조회 허용 목록을 만족해야 함
     * - 메뉴 접근 권한 보유 여부와 독립적으로 조회
     * - 비활성 메뉴 및 상위 메뉴 제외
     * - 비활성 상세 기능 권한 제외
     * - 직접 부여 및 상속 권한 반영
     */
    const basicReadPermissions =
        await db.permissions.findMany({
            where: {
                use_yn: "Y",

                // DB 기반 보안 등급 확인
                security_level: "GENERAL",

                // 서버 기본 조회 허용 목록 확인
                permission_code: {
                    in: Array.from(
                        GENERAL_PERMISSION_CODES
                    ),
                },

                // 사용 가능한 화면 메뉴만 포함
                menu_id: {
                    in: Array.from(
                        availableScreenMenuIds
                    ),
                },

                // 일반 권한은 부여된 기본 조회 권한만 허용
                ...(isAdmin
                    ? {}
                    : {
                        role_permissions: {
                            some: {
                                role_id: {
                                    in: roleIds,
                                },
                            },
                        },
                    }),
            },

            select: {
                permission_code: true,
            },
        });

    /**
     * 10. 최종 상세 기능 및 기본 조회 권한 Set 구성
     *
     * Set을 사용하여 중복 권한을 방지하고
     * 사용자별 예외 권한을 추가하거나 제거합니다.
     */
    const effectiveCodes =
        new Set(
            permissions.map(
                (permission) =>
                    permission.permission_code
            )
        );

    const effectiveBasicCodes =
        new Set(
            basicReadPermissions.map(
                (permission) =>
                    permission.permission_code
            )
        );

    /**
     * 11. 사용자별 예외 권한 적용
     *
     * - ADMIN은 예외 권한 적용 대상에서 제외
     * - 사용 가능한 전체 화면 메뉴의 예외 권한 조회
     * - 시스템 메뉴 및 하위 메뉴 제외
     * - 비활성 상세 기능 제외
     * - 예외 허용은 접근 가능한 메뉴에만 적용
     * - 예외 허용을 통한 메뉴 접근 권한 우회 방지
     * - 예외 차단은 메뉴 접근 권한과 독립적으로 적용
     * - 메뉴 접근 권한 해제 후 기본 조회 권한 복원 방지
     * - 예외 데이터가 없으면 기존 Role 권한 유지
     */
    if (!isAdmin) {

        const overrides =
            await db.user_permission_overrides.findMany({
                where: {
                    user_id: userId,

                    permissions: {
                        use_yn: "Y",

                        // 메뉴 접근 권한이 해제되더라도
                        // 기존 예외 차단 권한을 확인할 수 있도록
                        // 사용 가능한 전체 화면 메뉴 기준으로 조회
                        menu_id: {
                            in: Array.from(
                                availableScreenMenuIds
                            ),
                        },
                    },
                },

                select: {
                    is_allowed: true,

                    permissions: {
                        select: {
                            permission_code: true,
                            menu_id: true,
                            security_level: true,
                        },
                    },
                },
            });

        for (const override of overrides) {

            const permission =
                override.permissions;

            /**
             * 시스템 메뉴 및 상위 메뉴 확인
             *
             * 현재 메뉴부터 최상위 메뉴까지 탐색하여
             * 시스템 보호 메뉴에 포함되는지 확인합니다.
             */
            let currentId: number | null =
                permission.menu_id;

            const visited =
                new Set<number>();

            let protectedMenu = false;

            while (currentId !== null) {

                const menu =
                    menuMap.get(currentId);

                // 잘못된 메뉴 관계 및 보호 메뉴 제외
                if (
                    !menu ||
                    visited.has(currentId) ||
                    PROTECTED_MENU_CODES.has(
                        menu.menu_code
                    )
                ) {
                    protectedMenu = true;
                    break;
                }

                visited.add(currentId);

                currentId =
                    menu.parent_menu_id;
            }

            // 시스템 메뉴 및 하위 메뉴 예외 적용 제외
            if (protectedMenu) {
                continue;
            }

            /**
             * 사용자별 예외 허용
             *
             * 메뉴 접근 권한이 있는 경우에만 적용합니다.
             *
             * 예외 허용 권한을 통해 메뉴 접근 권한을
             * 우회하거나 기본 조회 권한을 추가로
             * 획득하지 못하도록 제한합니다.
             */
            if (override.is_allowed) {

                // 메뉴 접근 권한이 없는 경우
                // 사용자별 예외 허용 적용 제외
                if (
                    !roleAccessibleMenuIds.has(
                        permission.menu_id
                    )
                ) {
                    continue;
                }

                effectiveCodes.add(
                    permission.permission_code
                );

                // 기본 조회 허용 조건을 만족하는 경우
                // 기본 조회 권한에도 반영
                if (
                    permission.security_level === "GENERAL" &&
                    GENERAL_PERMISSION_CODES.has(
                        permission.permission_code
                    )
                ) {
                    effectiveBasicCodes.add(
                        permission.permission_code
                    );
                }

            } else {

                /**
                 * 사용자별 예외 차단
                 *
                 * 메뉴 접근 권한 보유 여부와 관계없이
                 * 기존 예외 차단 권한을 적용합니다.
                 *
                 * 메뉴 접근 권한이 해제되더라도
                 * 기본 조회 권한이 다시 허용되지 않도록
                 * 두 권한에서 모두 제거합니다.
                 */
                effectiveCodes.delete(
                    permission.permission_code
                );

                effectiveBasicCodes.delete(
                    permission.permission_code
                );
            }
        }
    }

    /**
     * 12. 최종 접근 권한 반환
     */
    return {
        canAccessSystemManagement,
        roles: roleCodes,

        menus: menuCodes,

        // 사용자별 예외 권한이 반영된 상세 기능 권한
        permissions:
            Array.from(effectiveCodes),

        // 사용자별 예외 권한이 반영된 기본 조회 권한
        basicReadPermissions:
            Array.from(effectiveBasicCodes),

        // 사이드바 메뉴 계층
        sidebarMenus,
    };
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetEffectiveRoles = withServiceLogging(
    "PERMISSIONS",
    "getEffectiveRoles",
    getEffectiveRoles
);
export { tracedGetEffectiveRoles as getEffectiveRoles };

const tracedGetEffectivePermissions = withServiceLogging(
    "PERMISSIONS",
    "getEffectivePermissions",
    getEffectivePermissions
);
export { tracedGetEffectivePermissions as getEffectivePermissions };
