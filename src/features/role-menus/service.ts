import { incrementAuthCacheVersion } from "@/lib/redis/cache-version";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";

import {
    getConfigurationRoleIds,
    validatePermissionConfigurationAdmin,
} from "@/features/permissions/configuration/role-service";

import {
    getSystemManagementMenuIds,
    isMenuAvailable,
} from "@/features/menus/policy";

import {
    getAffectedPermissionUserIds,
} from "@/features/permissions/affected-users";

import type { Prisma } from "@/generated/prisma/client";

import type {
    RoleMenuItem,
    RoleMenuConfiguration,
    SaveRoleMenusRequest,
    SaveRoleMenusResult,
} from "@/features/role-menus/types";

import { withServiceLogging } from "@/lib/logging/service-logger";


/**
 * MySQL INT 최대값
 */
const MAX_INT = 2147483647;


/**
 * ID 유효성 확인
 */
function isValidId(value: unknown): value is number {

    return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value > 0 &&
        value <= MAX_INT
    );
}


/**
 * 메뉴 ID 목록 유효성 검증
 *
 * - 배열 여부 확인
 * - 양의 정수 ID 확인
 * - 중복 메뉴 ID 차단
 */
function validateMenuIds(
    menuIds: unknown
): number[] {

    if (!Array.isArray(menuIds)) {
        throw new Error("INVALID_MENU_IDS");
    }

    const result: number[] = [];
    const uniqueIds = new Set<number>();

    for (const menuId of menuIds) {

        if (!isValidId(menuId)) {
            throw new Error("INVALID_MENU_IDS");
        }

        if (uniqueIds.has(menuId)) {
            throw new Error("DUPLICATE_MENU_ID");
        }

        uniqueIds.add(menuId);
        result.push(menuId);
    }

    return result;
}


/**
 * 메뉴 계층 경로 생성에 필요한 정보
 */
type MenuHierarchyItem = {

    menu_id: number;

    parent_menu_id: number | null;

    menu_name: string;
};


/**
 * 상위 메뉴를 포함한 메뉴 계층 경로 생성
 *
 * 예시:
 * ["인사 관리", "사원 관리"]
 */
function getMenuHierarchy(
    menuId: number,
    menuMap: ReadonlyMap<number, MenuHierarchyItem>
): string[] {

    const hierarchy: string[] = [];

    const visited = new Set<number>();

    let currentId: number | null = menuId;

    while (currentId !== null) {

        // 순환 참조 방지
        if (visited.has(currentId)) {
            break;
        }

        visited.add(currentId);

        const menu = menuMap.get(currentId);

        if (!menu) {
            break;
        }

        hierarchy.unshift(menu.menu_name);

        currentId = menu.parent_menu_id;
    }

    return hierarchy;
}


/**
 * 역할별 메뉴 접근 권한 조회
 *
 * - 활성 일반 업무 역할만 설정 가능
 * - ADMIN 및 USER 역할 제외
 * - 시스템 관리 영역 제외
 * - 비활성 메뉴 및 비활성 상위 메뉴 제외
 * - 실제 화면 경로가 존재하는 메뉴만 포함
 * - 직접 부여 및 상속 부여 구분
 *
 * 일반 조회 및 저장 트랜잭션에서 공통 사용합니다.
 */
async function getRoleMenuConfigurationWithDb(
    roleId: number,
    db: Prisma.TransactionClient
): Promise<RoleMenuConfiguration> {

    if (!isValidId(roleId)) {
        throw new Error("INVALID_ROLE_ID");
    }

    /**
     * 1. 설정 대상 역할 조회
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

    /**
     * 비활성 역할 설정 차단
     */
    if (role.use_yn !== "Y") {
        throw new Error("ROLE_INACTIVE");
    }

    /**
     * 시스템 역할 및 기본 역할 보호
     */
    if (
        role.is_system ||
        role.role_code === "ADMIN" ||
        role.role_code === "USER"
    ) {
        throw new Error("PROTECTED_ROLE");
    }

    /**
     * 2. 상속 관계를 포함한 활성 역할 조회
     *
     * 기존 상세 권한 설정 공통 함수를 사용합니다.
     */
    const effectiveRoleIds =
        await getConfigurationRoleIds(
            [roleId],
            db
        );

    /**
     * 3. 전체 메뉴 조회
     *
     * 메뉴 계층 및 상위 메뉴 활성 상태 검증을 위해
     * 비활성 메뉴도 함께 조회합니다.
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

    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    /**
     * 4. 시스템 관리 메뉴 ID 조회
     *
     * SYS 메뉴 및 모든 하위 메뉴를
     * 일반 업무 역할의 설정 대상에서 제외합니다.
     */
    const systemManagementMenuIds =
        getSystemManagementMenuIds(menus);

    /**
     * 5. 직접 부여 및 상속 메뉴 매핑 조회
     */
    const roleMenus = await db.role_menus.findMany({
        where: {
            role_id: {
                in: effectiveRoleIds,
            },
        },
        select: {
            role_id: true,
            menu_id: true,
        },
    });

    const directlyAssignedMenuIds =
        new Set<number>();

    const inheritedMenuIds =
        new Set<number>();

    for (const roleMenu of roleMenus) {

        if (roleMenu.role_id === roleId) {

            directlyAssignedMenuIds.add(
                roleMenu.menu_id
            );

        } else {

            inheritedMenuIds.add(
                roleMenu.menu_id
            );
        }
    }

    /**
     * 6. 설정 가능한 화면 메뉴 구성
     */
    const configurationMenus: RoleMenuItem[] = [];

    for (const menu of menus) {

        /**
         * 실제 화면 경로가 없는 그룹 메뉴 제외
         */
        if (!menu.menu_path?.trim()) {
            continue;
        }

        /**
         * 시스템 관리 메뉴 제외
         */
        if (
            systemManagementMenuIds.has(
                menu.menu_id
            )
        ) {
            continue;
        }

        /**
         * 메뉴 및 모든 상위 메뉴 활성 상태 확인
         */
        if (
            !isMenuAvailable(
                menu.menu_id,
                menuMap
            )
        ) {
            continue;
        }

        const directlyAssigned =
            directlyAssignedMenuIds.has(
                menu.menu_id
            );

        const inherited =
            inheritedMenuIds.has(
                menu.menu_id
            );

        configurationMenus.push({

            menuId: menu.menu_id,

            parentMenuId: menu.parent_menu_id,

            menuCode: menu.menu_code,

            menuName: menu.menu_name,

            menuPath: menu.menu_path,

            menuIcon: menu.menu_icon,

            menuHierarchy: getMenuHierarchy(
                menu.menu_id,
                menuMap
            ),

            sortOrder: menu.sort_order,

            directlyAssigned,

            inherited,

            isAllowed:
                directlyAssigned || inherited,
        });
    }

    /**
     * 7. 역할별 메뉴 접근 권한 설정 정보 반환
     */
    return {

        role: {

            roleId: role.role_id,

            roleCode: role.role_code,

            roleName: role.role_name,

            isSystem: role.is_system,

            useYn: role.use_yn,
        },

        menus: configurationMenus,
    };
}


/**
 * 역할별 메뉴 접근 권한 조회
 *
 * 요청자의 시스템 관리 권한을 검증한 후
 * 설정 대상 역할의 메뉴 접근 권한을 반환합니다.
 */
async function getRoleMenuConfiguration(
    roleId: number,
    currentUserId: number
): Promise<RoleMenuConfiguration> {

    await validatePermissionConfigurationAdmin(
        currentUserId
    );

    return getRoleMenuConfigurationWithDb(
        roleId,
        prisma
    );
}


/**
 * 역할별 메뉴 접근 권한 일괄 저장
 *
 * - 요청 데이터 검증
 * - 권한 변경 요청 직렬화
 * - 요청자 관리 권한 재검증
 * - 현재 메뉴 접근 권한 재조회
 * - 다른 관리자의 선행 변경 확인
 * - 신규 부여 및 기존 직접 부여 해제
 * - 비활성 및 설정 제외 메뉴 매핑 보존
 * - 상세 기능 권한 및 예외 권한 유지
 * - 변경 영향 사용자 조회
 */
async function saveRoleMenuConfiguration(
    roleId: number,
    request: SaveRoleMenusRequest,
    currentUserId: number
): Promise<SaveRoleMenusResult> {

    /**
     * 1. 요청 데이터 검증
     */
    if (!isValidId(roleId)) {
        throw new Error("INVALID_ROLE_ID");
    }

    if (
        !request ||
        typeof request !== "object" ||
        Array.isArray(request)
    ) {
        throw new Error("INVALID_MENU_REQUEST");
    }

    const originalMenuIds = validateMenuIds(
        request.originalMenuIds
    );

    const targetMenuIds = validateMenuIds(
        request.targetMenuIds
    );

    const originalMenuIdSet =
        new Set(originalMenuIds);

    const targetMenuIdSet =
        new Set(targetMenuIds);

    return prisma.$transaction(async (tx) => {

        /**
         * 2. 권한 변경 요청 직렬화
         */
        await lockAdminRole(tx);

        /**
         * 3. 요청자 권한 재검증
         *
         * 감사 정보에는 사용자 ID가 아닌
         * 사원 ID를 기록합니다.
         */
        const employeeId =
            await validatePermissionConfigurationAdmin(
                currentUserId,
                tx
            );

        /**
         * 4. 현재 DB 기준 메뉴 접근 권한 재조회
         */
        const configuration =
            await getRoleMenuConfigurationWithDb(
                roleId,
                tx
            );

        const configurableMenuMap = new Map(
            configuration.menus.map((menu) => [
                menu.menuId,
                menu,
            ])
        );

        /**
         * 현재 설정 가능한 메뉴 중
         * 해당 역할에 직접 부여된 메뉴 ID 조회
         *
         * 비활성 메뉴 및 시스템 관리 메뉴 등
         * 화면에 표시되지 않는 기존 매핑은
         * 변경 대상에 포함하지 않습니다.
         */
        const currentMenuIdSet = new Set(
            configuration.menus
                .filter(
                    (menu) => menu.directlyAssigned
                )
                .map(
                    (menu) => menu.menuId
                )
        );

        /**
         * 5. 다른 관리자의 선행 변경 확인
         *
         * 조회 당시 직접 부여된 메뉴와
         * 현재 DB의 직접 부여 메뉴가 다르면
         * 기존 설정을 덮어쓰지 않습니다.
         */
        const hasConflict =

            originalMenuIdSet.size !==
            currentMenuIdSet.size ||

            originalMenuIds.some(
                (menuId) =>
                    !currentMenuIdSet.has(menuId)
            );

        if (hasConflict) {
            throw new Error(
                "ROLE_MENU_CONFIGURATION_CONFLICT"
            );
        }

        /**
         * 6. 저장 대상 메뉴 전체 검증
         */
        for (const menuId of targetMenuIds) {

            const menu =
                configurableMenuMap.get(menuId);

            /**
             * 설정 불가능한 메뉴 부여 차단
             */
            if (!menu) {
                throw new Error(
                    "MENU_NOT_CONFIGURABLE"
                );
            }

            /**
             * 상속받은 메뉴의 신규 중복 부여 차단
             *
             * 이미 직접 부여된 기존 매핑은
             * 그대로 유지할 수 있습니다.
             */
            if (
                menu.inherited &&
                !menu.directlyAssigned
            ) {
                throw new Error(
                    "INHERITED_MENU_ALREADY_ASSIGNED"
                );
            }
        }

        /**
         * 7. 신규 부여 및 해제 대상 산출
         */
        const addedMenuIds =
            targetMenuIds.filter(
                (menuId) =>
                    !currentMenuIdSet.has(menuId)
            );

        const removedMenuIds =
            Array.from(currentMenuIdSet).filter(
                (menuId) =>
                    !targetMenuIdSet.has(menuId)
            );

        let addedCount = 0;

        let removedCount = 0;

        /**
         * 8. 신규 메뉴 접근 권한 부여
         */
        if (addedMenuIds.length > 0) {

            const result =
                await tx.role_menus.createMany({
                    data: addedMenuIds.map(
                        (menuId) => ({

                            role_id: roleId,

                            menu_id: menuId,

                            create_user: employeeId,
                        })
                    ),
                });

            addedCount = result.count;
        }

        /**
         * 9. 직접 부여된 메뉴 접근 권한 해제
         *
         * 선택한 역할의 직접 매핑만 삭제합니다.
         *
         * - 다른 역할의 메뉴 매핑 유지
         * - 상속 관계 유지
         * - role_permissions 유지
         * - 사용자 예외 권한 유지
         */
        if (removedMenuIds.length > 0) {

            const result =
                await tx.role_menus.deleteMany({
                    where: {

                        role_id: roleId,

                        menu_id: {
                            in: removedMenuIds,
                        },
                    },
                });

            removedCount = result.count;
        }

        /**
         * 10. 실제 변경 건수 산출
         */
        const changedCount =
            addedCount + removedCount;

        /**
         * 11. 권한 변경 영향 사용자 조회
         *
         * 해당 역할을 직접 보유한 사용자 및
         * 해당 역할을 상속받는 역할의 사용자 포함
         */
        // 메뉴 접근 권한 변경과 캐시 버전 증가를 함께 커밋합니다.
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
         * 12. 저장 결과 반환
         *
         * Redis/SSE 이벤트는 트랜잭션 완료 후
         * API에서 별도로 발행합니다.
         */
        return {

            addedCount,

            removedCount,

            changedCount,

            affectedUserIds,
        };

    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetRoleMenuConfiguration = withServiceLogging(
    "ROLE_MENUS",
    "getRoleMenuConfiguration",
    getRoleMenuConfiguration
);
export { tracedGetRoleMenuConfiguration as getRoleMenuConfiguration };

const tracedSaveRoleMenuConfiguration = withServiceLogging(
    "ROLE_MENUS",
    "saveRoleMenuConfiguration",
    saveRoleMenuConfiguration
);
export { tracedSaveRoleMenuConfiguration as saveRoleMenuConfiguration };
