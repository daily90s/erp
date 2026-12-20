import { incrementAuthCacheVersion } from "@/lib/redis/cache-version";
import { getSystemManagementAccess } from "@/lib/permissions/system-management-policy";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";
import { getAffectedPermissionUserIds } from "@/features/permissions/affected-users";

import type {
    Prisma,
} from "@/generated/prisma/client";

import {
    getConfigurablePermissionMenuIds,
} from "@/features/permissions/override-policy";

import type {
    PermissionRoleItem,
    PermissionConfigurationMenu,
    PermissionConfigurationItem,
    PermissionConfigurationChange,
    PermissionConfigurationSaveResult,
    RolePermissionConfiguration,
} from "@/features/permissions/configuration/types";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 상세 권한 설정 요청자 검증
 *
 * - 활성 사용자 확인
 * - ADMIN 또는 활성 시스템 관리 부서 소속 확인
 * - 감사 정보에 사용할 사원 ID 반환
 */
async function validatePermissionConfigurationAdmin(
    currentUserId: number,
    db: Prisma.TransactionClient = prisma
): Promise<number> {

    const requester = await db.users.findUnique({
        where: {
            user_id: currentUserId,
        },
        select: {
            employee_id: true,
            is_active: true,

        },
    });

    // 요청자 계정 존재 및 활성 상태 확인
    if (!requester || !requester.is_active) {
        throw new Error("REQUESTER_INACTIVE");
    }

    // ADMIN 또는 활성 시스템 관리 부서 소속 여부를 DB에서 재검증합니다.
    const access = await getSystemManagementAccess(currentUserId, db);
    if (!access.canAccessSystemManagement) {
        // 기존 API의 403 오류 계약을 유지합니다.
        throw new Error("ADMIN_PERMISSION_REQUIRED");
    }

    return requester.employee_id;
}

/**
 * 상세 권한 설정용 역할 정보 조회
 */
async function getPermissionConfigurationRoles(
    currentUserId: number
): Promise<PermissionRoleItem[]> {

    await validatePermissionConfigurationAdmin(
        currentUserId
    );

    const roles = await prisma.roles.findMany({
        where: {
            use_yn: "Y",

            // ADMIN은 전체 권한을 자동으로 부여받으므로
            // 상세 권한 설정 대상에서 제외
            role_code: {
                not: "ADMIN",
            },
        },
        select: {
            role_id: true,
            role_code: true,
            role_name: true,
            is_system: true,
            use_yn: true,
        },
        orderBy: [
            {
                is_system: "desc",
            },
            {
                role_name: "asc",
            },
            {
                role_id: "asc",
            },
        ],
    });

    return roles.map((role) => ({
        roleId: role.role_id,
        roleCode: role.role_code,
        roleName: role.role_name,
        isSystem: role.is_system,
        useYn: role.use_yn,
    }));
}

/**
 * 역할 상속 관계 조회
 *
 * - 선택한 역할 포함
 * - 활성 역할만 포함
 * - ADMIN 상속 제외
 * - 중복 및 순환 참조 방지
 */
async function getConfigurationRoleIds(
    initialRoleIds: number[],
    db: Prisma.TransactionClient = prisma
): Promise<number[]> {

    const roles = await db.roles.findMany({
        where: {
            use_yn: "Y",

            role_code: {
                not: "ADMIN",
            },
        },
        select: {
            role_id: true,
        },
    });

    const inheritances =
        await db.role_inheritances.findMany({
            select: {
                role_id: true,
                inherited_role_id: true,
            },
        });

    const availableRoleIds = new Set(
        roles.map((role) => role.role_id)
    );

    const inheritanceMap =
        new Map<number, number[]>();

    for (const inheritance of inheritances) {

        const inheritedRoleIds =
            inheritanceMap.get(
                inheritance.role_id
            ) ?? [];

        inheritedRoleIds.push(
            inheritance.inherited_role_id
        );

        inheritanceMap.set(
            inheritance.role_id,
            inheritedRoleIds
        );
    }

    const effectiveRoleIds = new Set<number>();

    /**
     * 역할 상속 관계 재귀 탐색
     */
    function collectRole(roleId: number): void {

        if (
            !availableRoleIds.has(roleId) ||
            effectiveRoleIds.has(roleId)
        ) {
            return;
        }

        effectiveRoleIds.add(roleId);

        const inheritedRoleIds =
            inheritanceMap.get(roleId) ?? [];

        for (const inheritedRoleId of inheritedRoleIds) {

            collectRole(inheritedRoleId);
        }
    }

    for (const roleId of initialRoleIds) {

        collectRole(roleId);
    }

    return Array.from(effectiveRoleIds);
}

/**
 * 상세 권한 설정 대상 메뉴 및 기능 권한 조회
 *
 * 역할별 상세 권한 설정과
 * 사용자별 예외 권한 설정에서 공통 사용합니다.
 */
async function getPermissionConfigurationData(
    roleIds: number[],
    db: Prisma.TransactionClient = prisma
) {

    /**
     * 1. 전체 메뉴 조회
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
            {
                sort_order: "asc",
            },
            {
                menu_id: "asc",
            },
        ],
    });

    /**
     * 2. 역할에 부여된 메뉴 접근 권한 조회
     */
    const roleMenus = await db.role_menus.findMany({
        where: {
            role_id: {
                in: roleIds,
            },
        },
        select: {
            menu_id: true,
        },
    });

    const accessibleMenuIds = new Set(
        roleMenus.map(
            (roleMenu) => roleMenu.menu_id
        )
    );

    /**
     * 3. 상세 권한 설정 가능 메뉴 산출
     *
     * - 메뉴 접근 권한 확인
     * - 활성 메뉴 확인
     * - 시스템 메뉴 및 하위 메뉴 제외
     */
    const configurableMenuIds =
        getConfigurablePermissionMenuIds(
            menus,
            accessibleMenuIds
        );

    const configurableMenuIdSet =
        new Set(configurableMenuIds);

    /**
     * 4. 상세 권한 설정 메뉴의 상위 메뉴 포함
     */
    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    const treeMenuIds = new Set<number>();

    for (const menuId of configurableMenuIds) {

        let currentId: number | null = menuId;

        const visited = new Set<number>();

        while (currentId !== null) {

            if (visited.has(currentId)) {
                break;
            }

            visited.add(currentId);

            const menu = menuMap.get(currentId);

            if (!menu) {
                break;
            }

            treeMenuIds.add(currentId);

            currentId = menu.parent_menu_id;
        }
    }

    /**
     * 5. 메뉴 트리 객체 생성
     */
    const configurationMenuMap =
        new Map<number, PermissionConfigurationMenu>();

    for (const menu of menus) {

        if (!treeMenuIds.has(menu.menu_id)) {
            continue;
        }

        configurationMenuMap.set(
            menu.menu_id,
            {
                menuId: menu.menu_id,
                parentMenuId: menu.parent_menu_id,
                menuCode: menu.menu_code,
                menuName: menu.menu_name,

                menuPath:
                    configurableMenuIdSet.has(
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
     * 6. 메뉴 계층 구성
     */
    const configurationMenus:
        PermissionConfigurationMenu[] = [];

    for (const menu of menus) {

        const configurationMenu =
            configurationMenuMap.get(
                menu.menu_id
            );

        if (!configurationMenu) {
            continue;
        }

        if (menu.parent_menu_id === null) {

            configurationMenus.push(
                configurationMenu
            );

            continue;
        }

        const parentMenu =
            configurationMenuMap.get(
                menu.parent_menu_id
            );

        if (parentMenu) {

            parentMenu.children.push(
                configurationMenu
            );
        }
    }

    /**
     * 7. 설정 가능한 상세 기능 권한 조회
     */
    const permissions =
        await db.permissions.findMany({
            where: {
                use_yn: "Y",

                menu_id: {
                    in: configurableMenuIds,
                },
            },
            select: {
                permission_id: true,
                menu_id: true,
                permission_code: true,
                permission_name: true,
                permission_description: true,
                security_level: true,
                sort_order: true,
            },
            orderBy: [
                {
                    menu_id: "asc",
                },
                {
                    sort_order: "asc",
                },
                {
                    permission_id: "asc",
                },
            ],
        });

    /**
     * 8. 역할에 부여된 상세 기능 권한 조회
     */
    const rolePermissions =
        await db.role_permissions.findMany({
            where: {
                role_id: {
                    in: roleIds,
                },

                permission_id: {
                    in: permissions.map(
                        (permission) =>
                            permission.permission_id
                    ),
                },
            },
            select: {
                role_id: true,
                permission_id: true,
            },
        });

    return {
        menus: configurationMenus,
        permissions,
        rolePermissions,
    };
}

/**
 * 역할별 상세 권한 설정 조회 공통 처리
 *
 * 트랜잭션 내부에서도 재사용할 수 있도록
 * DB 객체를 전달받습니다.
 */
async function getRolePermissionConfigurationWithDb(
    roleId: number,
    db: Prisma.TransactionClient
): Promise<RolePermissionConfiguration> {

    /**
     * 1. 선택한 역할 조회
     */
    const role = await db.roles.findUnique({
        where: {
            role_id: roleId,
        },
        select: {
            role_id: true,
            role_code: true,
            role_name: true,
            is_system: true,
            use_yn: true,
        },
    });

    if (!role) {
        throw new Error("ROLE_NOT_FOUND");
    }

    if (role.use_yn !== "Y") {
        throw new Error("ROLE_INACTIVE");
    }

    // ADMIN은 상세 기능 권한 설정 대상에서 제외
    if (role.role_code === "ADMIN") {
        throw new Error("ADMIN_ROLE_PROTECTED");
    }

    /**
     * 2. 직접 및 상속 역할 ID 조회
     */
    const roleIds = await getConfigurationRoleIds(
        [roleId],
        db
    );

    /**
     * 3. 설정 가능한 메뉴 및 기능 권한 조회
     */
    const configuration =
        await getPermissionConfigurationData(
            roleIds,
            db
        );

    /**
     * 4. 직접 부여된 상세 기능 권한
     */
    const directlyAssignedIds = new Set(
        configuration.rolePermissions
            .filter(
                (rolePermission) =>
                    rolePermission.role_id === roleId
            )
            .map(
                (rolePermission) =>
                    rolePermission.permission_id
            )
    );

    /**
     * 5. 상속받은 상세 기능 권한
     */
    const inheritedPermissionIds = new Set(
        configuration.rolePermissions
            .filter(
                (rolePermission) =>
                    rolePermission.role_id !== roleId
            )
            .map(
                (rolePermission) =>
                    rolePermission.permission_id
            )
    );

    /**
     * 6. 화면 반환용 상세 권한 정보 구성
     */
    const permissions: PermissionConfigurationItem[] =
        configuration.permissions.map(
            (permission) => {

                const directlyAssigned =
                    directlyAssignedIds.has(
                        permission.permission_id
                    );

                const inherited =
                    inheritedPermissionIds.has(
                        permission.permission_id
                    );

                const isAllowed =
                    directlyAssigned || inherited;

                return {
                    permissionId:
                    permission.permission_id,

                    menuId:
                    permission.menu_id,

                    permissionCode:
                    permission.permission_code,

                    permissionName:
                    permission.permission_name,

                    permissionDescription:
                    permission.permission_description,

                    securityLevel:
                    permission.security_level,

                    sortOrder:
                    permission.sort_order,

                    defaultAllowed:
                    isAllowed,

                    isAllowed,

                    directlyAssigned,

                    inherited,

                    // 역할 설정에서는 사용자별 예외 미사용
                    overrideAllowed: null,
                };
            }
        );

    return {
        role: {
            roleId: role.role_id,
            roleCode: role.role_code,
            roleName: role.role_name,
            isSystem: role.is_system,
            useYn: role.use_yn,
        },

        menus: configuration.menus,

        permissions,
    };
}

/**
 * 역할별 상세 권한 설정 조회
 */
async function getRolePermissionConfiguration(
    roleId: number,
    currentUserId: number
): Promise<RolePermissionConfiguration> {

    return prisma.$transaction(async (tx) => {

        await validatePermissionConfigurationAdmin(
            currentUserId,
            tx
        );

        return getRolePermissionConfigurationWithDb(
            roleId,
            tx
        );
    });
}

/**
 * 상세 기능 권한 변경 요청 검증
 *
 * - 배열 여부 확인
 * - 유효한 권한 ID 확인
 * - Boolean 타입 확인
 * - 중복 권한 ID 방지
 */
export function validatePermissionConfigurationChanges(
    changes: PermissionConfigurationChange[]
): void {

    if (!Array.isArray(changes)) {
        throw new Error("INVALID_PERMISSION_CHANGES");
    }

    const permissionIds = new Set<number>();

    for (const change of changes) {

        if (
            !change ||
            !Number.isSafeInteger(
                change.permissionId
            ) ||
            change.permissionId <= 0 ||
            typeof change.isAllowed !== "boolean"
        ) {
            throw new Error("INVALID_PERMISSION_CHANGES");
        }

        if (
            permissionIds.has(
                change.permissionId
            )
        ) {
            throw new Error("DUPLICATE_PERMISSION_IDS");
        }

        permissionIds.add(
            change.permissionId
        );
    }
}

/**
 * 역할별 상세 권한 일괄 저장
 *
 * - ADMIN 행 잠금을 통한 변경 요청 직렬화
 * - 요청자 계정 및 ADMIN 권한 재검증
 * - 메뉴 접근 권한 재검증
 * - 시스템 메뉴 및 하위 메뉴 설정 방지
 * - 비활성 기능 권한 설정 방지
 * - 상속 권한 직접 차단 방지
 * - 변경된 상세 권한만 저장
 * - 감사 정보에 사원 ID 기록
 * - 권한 변경의 영향을 받는 사용자 조회
 * - 실시간 권한 변경 이벤트 발행 대상 반환
 * - 하나라도 실패하면 전체 롤백
 */
async function saveRolePermissionConfiguration(
    roleId: number,
    changes: PermissionConfigurationChange[],
    currentUserId: number
): Promise<PermissionConfigurationSaveResult> {

    validatePermissionConfigurationChanges(
        changes
    );

    return prisma.$transaction(async (tx) => {

        /**
         * 1. 권한 변경 요청 직렬화
         */
        await lockAdminRole(tx);

        /**
         * 2. 요청자 권한 재검증
         */
        const employeeId =
            await validatePermissionConfigurationAdmin(
                currentUserId,
                tx
            );

        /**
         * 3. 현재 DB 기준 상세 권한 재조회
         *
         * 클라이언트에서 전달된 메뉴 및 권한 정보를
         * 그대로 신뢰하지 않습니다.
         */
        const configuration =
            await getRolePermissionConfigurationWithDb(
                roleId,
                tx
            );

        const permissionMap = new Map(
            configuration.permissions.map(
                (permission) => [
                    permission.permissionId,
                    permission,
                ]
            )
        );

        /**
         * 4. 전체 변경 요청 사전 검증
         */
        for (const change of changes) {

            const permission =
                permissionMap.get(
                    change.permissionId
                );

            // 설정 불가능한 상세 기능 권한 차단
            if (!permission) {
                throw new Error(
                    "PERMISSION_NOT_CONFIGURABLE"
                );
            }

            // 상속받은 권한 자체는 역할 설정에서
            // 직접 차단할 수 없음
            if (
                permission.inherited &&
                !change.isAllowed
            ) {
                throw new Error(
                    "INHERITED_PERMISSION_PROTECTED"
                );
            }
        }

        let changedCount = 0;

        /**
         * 5. 변경된 상세 기능 권한 저장
         */
        for (const change of changes) {

            const permission =
                permissionMap.get(
                    change.permissionId
                )!;

            /**
             * 권한 허용
             */
            if (change.isAllowed) {

                // 직접 또는 상속으로 이미 부여된
                // 권한은 중복 등록하지 않음
                if (permission.isAllowed) {
                    continue;
                }

                await tx.role_permissions.create({
                    data: {
                        role_id: roleId,

                        permission_id:
                        change.permissionId,

                        create_user: employeeId,
                    },
                });

                changedCount++;

                continue;
            }

            /**
             * 직접 부여된 권한 해제
             */
            if (!permission.directlyAssigned) {
                continue;
            }

            const result =
                await tx.role_permissions.deleteMany({
                    where: {
                        role_id: roleId,

                        permission_id:
                        change.permissionId,
                    },
                });

            changedCount += result.count;
        }

        /**
         * 6. 권한 변경의 영향을 받는 사용자 조회
         *
         * 공통 모듈의 getAffectedPermissionUserIds()
         * 함수를 사용하여 실시간 권한 갱신 대상을 조회합니다.
         *
         * - 변경된 역할을 직접 부여받은 사용자 포함
         * - 변경된 역할을 상속받는 역할의 사용자 포함
         * - 다단계 역할 상속 관계 반영
         * - 사용자 ID 중복 제거
         *
         * 실제 상세 기능 권한 변경이 발생한 경우에만
         * 영향받는 사용자 ID를 조회합니다.
         *
         * 변경사항이 없는 경우 불필요한 DB 조회 및
         * 실시간 이벤트 발행을 방지하기 위해
         * 빈 배열을 반환합니다.
         *
         * 동일한 Prisma 트랜잭션 객체를 전달하여
         * 권한 저장 및 영향 사용자 조회를
         * 하나의 트랜잭션 내부에서 처리합니다.
         */
        // 상세 권한 변경과 동일한 트랜잭션에서 캐시 버전을 증가시킵니다.
        if (changedCount > 0) {
            await incrementAuthCacheVersion(tx, employeeId);
        }

        const affectedUserIds =
            changedCount > 0
                ? await getAffectedPermissionUserIds(
                    roleId,
                    tx
                )
                : [];

        /**
         * 7. 저장 결과 반환
         *
         * changedCount:
         * 실제 변경된 상세 기능 권한 건수
         *
         * affectedUserIds:
         * 권한 변경의 영향을 받는 사용자 ID 목록
         *
         * Redis Pub/Sub 이벤트 발행 및 SSE 전송은
         * 트랜잭션 내부에서 직접 수행하지 않습니다.
         *
         * DB 트랜잭션이 정상적으로 완료된 이후
         * API에서 공통 이벤트 발행 함수를 호출합니다.
         *
         * 이를 통해 트랜잭션 롤백 시 잘못된 이벤트가
         * 발행되는 것을 방지하고, Redis 이벤트 발행 실패가
         * DB 저장 결과에 영향을 주지 않도록 처리합니다.
         */
        return {
            changedCount,
            affectedUserIds,
        };

    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedValidatePermissionConfigurationAdmin = withServiceLogging(
    "PERMISSIONS",
    "validatePermissionConfigurationAdmin",
    validatePermissionConfigurationAdmin
);
export { tracedValidatePermissionConfigurationAdmin as validatePermissionConfigurationAdmin };

const tracedGetPermissionConfigurationRoles = withServiceLogging(
    "PERMISSIONS",
    "getPermissionConfigurationRoles",
    getPermissionConfigurationRoles
);
export { tracedGetPermissionConfigurationRoles as getPermissionConfigurationRoles };

const tracedGetConfigurationRoleIds = withServiceLogging(
    "PERMISSIONS",
    "getConfigurationRoleIds",
    getConfigurationRoleIds
);
export { tracedGetConfigurationRoleIds as getConfigurationRoleIds };

const tracedGetPermissionConfigurationData = withServiceLogging(
    "PERMISSIONS",
    "getPermissionConfigurationData",
    getPermissionConfigurationData
);
export { tracedGetPermissionConfigurationData as getPermissionConfigurationData };

const tracedGetRolePermissionConfiguration = withServiceLogging(
    "PERMISSIONS",
    "getRolePermissionConfiguration",
    getRolePermissionConfiguration
);
export { tracedGetRolePermissionConfiguration as getRolePermissionConfiguration };

const tracedSaveRolePermissionConfiguration = withServiceLogging(
    "PERMISSIONS",
    "saveRolePermissionConfiguration",
    saveRolePermissionConfiguration
);
export { tracedSaveRolePermissionConfiguration as saveRolePermissionConfiguration };
