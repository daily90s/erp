import { incrementAuthCacheVersion } from "@/lib/redis/cache-version";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";

import type {
    Prisma,
} from "@/generated/prisma/client";

import {
    getEffectiveRoles,
} from "@/features/permissions/effective/service";

import {
    validatePermissionConfigurationAdmin,
    validatePermissionConfigurationChanges,
    getPermissionConfigurationData,
} from "@/features/permissions/configuration/role-service";

import type {
    PermissionUserItem,
    PermissionConfigurationItem,
    UserPermissionConfiguration,
    SaveUserPermissionsRequest,
    UserPermissionConfigurationSaveResult,
} from "@/features/permissions/configuration/types";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 사용자별 예외 권한 설정 대상 사용자 목록 조회
 *
 * - 활성 사용자만 조회
 * - ADMIN 사용자 제외
 * - 사원 및 부서 정보 포함
 * - 직접 부여된 활성 역할 정보 포함
 * - 예외 권한 설정 여부 포함
 */
async function getPermissionConfigurationUsers(
    currentUserId: number
): Promise<PermissionUserItem[]> {

    await validatePermissionConfigurationAdmin(
        currentUserId
    );

    const users = await prisma.users.findMany({
        where: {
            is_active: true,

            // ADMIN 사용자 제외
            user_roles: {
                none: {
                    roles: {
                        role_code: "ADMIN",
                        is_system: true,
                    },
                },
            },
        },

        select: {
            user_id: true,
            login_id: true,
            employee_id: true,

            employees: {
                select: {
                    employee_number: true,
                    employee_name: true,

                    departments: {
                        select: {
                            department_name: true,
                        },
                    },
                },
            },

            user_roles: {
                where: {
                    roles: {
                        use_yn: "Y",
                    },
                },

                select: {
                    roles: {
                        select: {
                            role_id: true,
                            role_code: true,
                            role_name: true,
                            is_system: true,
                            use_yn: true,
                        },
                    },
                },
            },

            _count: {
                select: {
                    user_permission_overrides: true,
                },
            },
        },

        orderBy: [
            {
                employees: {
                    employee_name: "asc",
                },
            },
            {
                user_id: "asc",
            },
        ],
    });

    return users.map((user) => ({

        userId:
        user.user_id,

        loginId:
        user.login_id,

        employeeId:
        user.employee_id,

        employeeNumber:
        user.employees.employee_number,

        employeeName:
        user.employees.employee_name,

        departmentName:
        user.employees.departments.department_name,

        roles: user.user_roles.map(
            ({ roles }) => ({
                roleId: roles.role_id,
                roleCode: roles.role_code,
                roleName: roles.role_name,
                isSystem: roles.is_system,
                useYn: roles.use_yn,
            })
        ),

        // 별도 ON/OFF 컬럼 없이
        // 예외 권한 데이터 존재 여부로 판단
        overrideEnabled:
            user._count.user_permission_overrides > 0,
    }));
}

/**
 * 사용자별 예외 권한 설정 조회 공통 처리
 *
 * 일반 조회 및 저장 트랜잭션 내부에서
 * 동일한 권한 산출 로직을 사용합니다.
 */
async function getUserPermissionConfigurationWithDb(
    userId: number,
    db: Prisma.TransactionClient
): Promise<UserPermissionConfiguration> {

    /**
     * 1. 선택한 사용자 정보 조회
     */
    const user = await db.users.findUnique({
        where: {
            user_id: userId,
        },

        select: {
            user_id: true,
            login_id: true,
            employee_id: true,
            is_active: true,

            employees: {
                select: {
                    employee_number: true,
                    employee_name: true,

                    departments: {
                        select: {
                            department_name: true,
                        },
                    },
                },
            },

            user_roles: {
                where: {
                    roles: {
                        use_yn: "Y",
                    },
                },

                select: {
                    roles: {
                        select: {
                            role_id: true,
                            role_code: true,
                            role_name: true,
                            is_system: true,
                            use_yn: true,
                        },
                    },
                },
            },
        },
    });

    // 사용자 존재 여부 확인
    if (!user) {
        throw new Error("USER_NOT_FOUND");
    }

    // 비활성 사용자 설정 방지
    if (!user.is_active) {
        throw new Error("USER_INACTIVE");
    }

    /**
     * 2. 사용자의 유효 역할 조회
     *
     * - 직접 부여된 역할
     * - 상속받은 역할
     * - 활성 역할만 포함
     */
    const effectiveRoles =
        await getEffectiveRoles(
            userId,
            db
        );

    /**
     * 3. ADMIN 사용자 보호
     */
    // 비활성 ADMIN ROLE도 보호 대상으로 판단합니다.
    const isAdmin = await db.user_roles.findFirst({
        where: { user_id: userId, roles: { role_code: "ADMIN", is_system: true } },
        select: { role_id: true },
    });

    if (isAdmin) {
        throw new Error("ADMIN_USER_PROTECTED");
    }

    const effectiveRoleIds =
        effectiveRoles.map(
            (role) => role.role_id
        );

    const directRoleIds = new Set(
        user.user_roles.map(
            (userRole) =>
                userRole.roles.role_id
        )
    );

    /**
     * 4. 설정 가능한 메뉴 및 상세 기능 조회
     *
     * 역할별 상세 권한 설정 서비스의
     * 공통 조회 기능을 재사용합니다.
     *
     * - 접근 가능한 메뉴만 포함
     * - 비활성 메뉴 제외
     * - 시스템 메뉴 및 하위 메뉴 제외
     * - 비활성 상세 기능 권한 제외
     */
    const configuration =
        await getPermissionConfigurationData(
            effectiveRoleIds,
            db
        );

    /**
     * 5. 역할 기본 권한 산출
     *
     * 직접 부여 및 상속된 역할의
     * 상세 기능 권한을 모두 합산합니다.
     */
    const defaultPermissionIds = new Set(
        configuration.rolePermissions.map(
            (rolePermission) =>
                rolePermission.permission_id
        )
    );

    /**
     * 6. 직접 부여된 역할의 상세 기능 권한
     */
    const directlyAssignedPermissionIds = new Set(
        configuration.rolePermissions
            .filter(
                (rolePermission) =>
                    directRoleIds.has(
                        rolePermission.role_id
                    )
            )
            .map(
                (rolePermission) =>
                    rolePermission.permission_id
            )
    );

    /**
     * 7. 상속받은 역할의 상세 기능 권한
     */
    const inheritedPermissionIds = new Set(
        configuration.rolePermissions
            .filter(
                (rolePermission) =>
                    !directRoleIds.has(
                        rolePermission.role_id
                    )
            )
            .map(
                (rolePermission) =>
                    rolePermission.permission_id
            )
    );

    /**
     * 8. 기존 사용자별 예외 권한 조회
     *
     * 현재 접근할 수 없는 메뉴의 예외 권한도
     * ON/OFF 상태 확인을 위해 조회합니다.
     *
     * 화면 표시 및 예외 권한 개별 설정은
     * 현재 설정 가능한 메뉴의 권한으로 제한합니다.
     *
     * 실제 권한 적용 여부는 공통 권한 계산 서비스에서 판단하며,
     * 메뉴 접근 권한이 제거되더라도 기존 예외 차단은
     * 기본 참조 조회 권한에 적용될 수 있습니다.
     */
    const overrides =
        await db.user_permission_overrides.findMany({
            where: {
                user_id: userId,
            },

            select: {
                permission_id: true,
                is_allowed: true,
            },
        });

    const overrideMap = new Map(
        overrides.map(
            (override) => [
                override.permission_id,
                override.is_allowed,
            ]
        )
    );

    /**
     * 9. 예외 권한 설정 상태 산출
     *
     * 예외 데이터가 하나라도 존재하면 ON
     * 예외 데이터가 존재하지 않으면 OFF
     */
    const overrideEnabled =
        overrides.length > 0;

    /**
     * 10. 화면 반환용 상세 기능 권한 구성
     */
    const permissions: PermissionConfigurationItem[] =
        configuration.permissions.map(
            (permission) => {

                /**
                 * 역할 기본 권한
                 */
                const defaultAllowed =
                    defaultPermissionIds.has(
                        permission.permission_id
                    );

                /**
                 * 사용자별 예외 권한
                 *
                 * true  : 예외 허용
                 * false : 예외 차단
                 * null  : 역할 기본 권한 적용
                 */
                const overrideAllowed =
                    overrideMap.get(
                        permission.permission_id
                    ) ?? null;

                /**
                 * 최종 적용 권한
                 *
                 * 사용자별 예외 권한이 존재하면
                 * 역할 기본 권한보다 우선 적용합니다.
                 *
                 * false도 유효한 예외 권한이므로
                 * || 대신 ?? 연산자를 사용합니다.
                 */
                const isAllowed =
                    overrideAllowed ?? defaultAllowed;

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

                    defaultAllowed,

                    isAllowed,

                    directlyAssigned:
                        directlyAssignedPermissionIds.has(
                            permission.permission_id
                        ),

                    inherited:
                        inheritedPermissionIds.has(
                            permission.permission_id
                        ),

                    overrideAllowed,
                };
            }
        );

    /**
     * 11. 사용자 정보 구성
     */
    const configurationUser: PermissionUserItem = {

        userId:
        user.user_id,

        loginId:
        user.login_id,

        employeeId:
        user.employee_id,

        employeeNumber:
        user.employees.employee_number,

        employeeName:
        user.employees.employee_name,

        departmentName:
        user.employees.departments.department_name,

        roles: user.user_roles.map(
            ({ roles }) => ({
                roleId: roles.role_id,
                roleCode: roles.role_code,
                roleName: roles.role_name,
                isSystem: roles.is_system,
                useYn: roles.use_yn,
            })
        ),

        overrideEnabled,
    };

    /**
     * 12. 최종 조회 결과 반환
     */
    return {
        user: configurationUser,

        overrideEnabled,

        menus: configuration.menus,

        permissions,
    };
}

/**
 * 사용자별 예외 권한 설정 조회
 *
 * 조회 요청자의 시스템 관리 권한을 확인하고
 * 동일한 트랜잭션 내에서 설정 정보를 조회합니다.
 */
async function getUserPermissionConfiguration(
    userId: number,
    currentUserId: number
): Promise<UserPermissionConfiguration> {

    return prisma.$transaction(async (tx) => {

        await validatePermissionConfigurationAdmin(
            currentUserId,
            tx
        );

        return getUserPermissionConfigurationWithDb(
            userId,
            tx
        );
    });
}

/**
 * 사용자별 예외 권한 저장 요청 검증
 */
function validateSaveUserPermissionsRequest(
    request: SaveUserPermissionsRequest
): void {

    // 요청 객체 검증
    if (
        !request ||
        typeof request !== "object"
    ) {
        throw new Error(
            "INVALID_USER_PERMISSION_REQUEST"
        );
    }

    // 예외 권한 ON/OFF 상태 검증
    if (
        typeof request.overrideEnabled !== "boolean"
    ) {
        throw new Error(
            "INVALID_OVERRIDE_ENABLED"
        );
    }

    // 상세 기능 권한 변경 정보 검증
    validatePermissionConfigurationChanges(
        request.changes
    );
}

/**
 * 사용자별 예외 권한 일괄 저장
 *
 * [ON]
 *
 * - 역할 기본 권한과 다른 권한만 예외로 저장
 * - 역할 기본 권한으로 복원한 권한은 예외 삭제
 * - 수정하지 않은 기존 예외 권한 유지
 *
 * [OFF]
 *
 * - 해당 사용자의 모든 예외 권한 삭제
 * - 역할 기본 권한으로 복원
 *
 * [공통]
 *
 * - 요청자 시스템 관리 권한 재검증
 * - 대상 사용자 활성 상태 확인
 * - ADMIN 사용자 보호
 * - 메뉴 접근 권한 재검증
 * - 시스템 메뉴 및 하위 메뉴 설정 방지
 * - 감사 정보에 사원 ID 기록
 * - 트랜잭션을 통한 일괄 처리
 */
async function saveUserPermissionConfiguration(
    userId: number,
    request: SaveUserPermissionsRequest,
    currentUserId: number
): Promise<UserPermissionConfigurationSaveResult> {

    /**
     * 1. 저장 요청 데이터 검증
     */
    validateSaveUserPermissionsRequest(
        request
    );

    return prisma.$transaction(async (tx) => {

        /**
         * 2. 권한 변경 요청 직렬화
         *
         * 역할 변경 및 사용자별 예외 권한 변경이
         * 동시에 수행되는 상황을 제어합니다.
         */
        await lockAdminRole(tx);

        /**
         * 3. 요청자 시스템 관리 권한 재검증
         *
         * 감사 정보에 사용할 사원 ID를 반환받습니다.
         */
        const employeeId =
            await validatePermissionConfigurationAdmin(
                currentUserId,
                tx
            );

        /**
         * 4. 대상 사용자의 현재 권한 정보 재조회
         *
         * 클라이언트에서 전달된 역할 기본 권한 및
         * 메뉴 접근 정보를 신뢰하지 않습니다.
         */
        const configuration =
            await getUserPermissionConfigurationWithDb(
                userId,
                tx
            );

        /**
         * 5. 사용자별 예외 권한 OFF 처리
         *
         * OFF 상태로 저장하면 해당 사용자의
         * 모든 예외 권한을 삭제합니다.
         *
         * 현재 접근할 수 없는 메뉴에 남아 있는
         * 기존 예외 권한도 함께 삭제합니다.
         */
        if (!request.overrideEnabled) {

            const result =
                await tx.user_permission_overrides.deleteMany({
                    where: {
                        user_id: userId,
                    },
                });

            // 예외 권한 전체 삭제가 실제로 발생한 경우 버전을 증가시킵니다.
            if (result.count > 0) {
                await incrementAuthCacheVersion(tx, employeeId);
            }

            return {

                changedCount:
                result.count,

                affectedUserIds:
                    result.count > 0
                        ? [userId]
                        : [],

                overrideEnabled:
                    false,
            };
        }

        /**
         * 6. 설정 가능한 상세 기능 권한 Map 구성
         */
        const permissionMap = new Map(
            configuration.permissions.map(
                (permission) => [
                    permission.permissionId,
                    permission,
                ]
            )
        );

        /**
         * 7. 전체 변경 요청 사전 검증
         *
         * 하나라도 설정할 수 없는 권한이면
         * 전체 저장 요청을 중단합니다.
         */
        for (const change of request.changes) {

            if (
                !permissionMap.has(
                    change.permissionId
                )
            ) {
                throw new Error(
                    "PERMISSION_NOT_CONFIGURABLE"
                );
            }
        }

        let changedCount = 0;

        /**
         * 8. 사용자별 예외 권한 ON 처리
         *
         * 화면에서 실제 변경된 권한만 처리합니다.
         *
         * 변경 요청에 포함되지 않은 기존 예외 권한은
         * 역할 기본 권한이 변경되었더라도 유지합니다.
         */
        for (const change of request.changes) {

            const permission =
                permissionMap.get(
                    change.permissionId
                )!;

            /**
             * 8-1. 역할 기본 권한과 동일한 경우
             *
             * 별도의 사용자 예외 권한이 필요하지 않으므로
             * 기존 예외 권한이 존재하면 삭제합니다.
             */
            if (
                change.isAllowed ===
                permission.defaultAllowed
            ) {

                if (
                    permission.overrideAllowed === null
                ) {
                    continue;
                }

                const result =
                    await tx.user_permission_overrides.deleteMany({
                        where: {
                            user_id: userId,

                            permission_id:
                            change.permissionId,
                        },
                    });

                changedCount += result.count;

                continue;
            }

            /**
             * 8-2. 기존 예외 권한과 동일한 경우
             *
             * 실제 변경 사항이 없으므로
             * 불필요한 UPDATE를 수행하지 않습니다.
             */
            if (
                permission.overrideAllowed ===
                change.isAllowed
            ) {
                continue;
            }

            /**
             * 8-3. 역할 기본 권한과 다른 경우
             *
             * 사용자별 예외 권한을 등록하거나 수정합니다.
             *
             * 복합 기본키:
             * user_id + permission_id
             */
            await tx.user_permission_overrides.upsert({

                where: {
                    user_id_permission_id: {

                        user_id:
                        userId,

                        permission_id:
                        change.permissionId,
                    },
                },

                /**
                 * 기존 예외 권한 수정
                 */
                update: {

                    is_allowed:
                    change.isAllowed,

                    update_user:
                    employeeId,

                    update_dt:
                        new Date(),
                },

                /**
                 * 신규 예외 권한 등록
                 */
                create: {

                    user_id:
                    userId,

                    permission_id:
                    change.permissionId,

                    is_allowed:
                    change.isAllowed,

                    create_user:
                    employeeId,
                },
            });

            changedCount++;
        }

        /**
         * 9. 저장 이후 실제 예외 권한 개수 조회
         *
         * ON 상태로 저장했더라도
         * 역할 기본 권한과 차이가 없다면
         * 최종적으로 OFF 상태가 됩니다.
         */
        // 예외 권한 추가·변경·삭제와 버전 증가를 함께 커밋합니다.
        if (changedCount > 0) {
            await incrementAuthCacheVersion(tx, employeeId);
        }

        const overrideCount =
            await tx.user_permission_overrides.count({
                where: {
                    user_id: userId,
                },
            });

        /**
         * 10. 저장 결과 반환
         *
         * 캐시 버전은 동일 트랜잭션 내부에서 증가시키고,
         * SSE 이벤트 발행은 커밋 이후 기존 API에서 처리합니다.
         */
        return {

            changedCount,

            affectedUserIds:
                changedCount > 0
                    ? [userId]
                    : [],

            overrideEnabled:
                overrideCount > 0,
        };

    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetPermissionConfigurationUsers = withServiceLogging(
    "PERMISSIONS",
    "getPermissionConfigurationUsers",
    getPermissionConfigurationUsers
);
export { tracedGetPermissionConfigurationUsers as getPermissionConfigurationUsers };

const tracedGetUserPermissionConfiguration = withServiceLogging(
    "PERMISSIONS",
    "getUserPermissionConfiguration",
    getUserPermissionConfiguration
);
export { tracedGetUserPermissionConfiguration as getUserPermissionConfiguration };

const tracedSaveUserPermissionConfiguration = withServiceLogging(
    "PERMISSIONS",
    "saveUserPermissionConfiguration",
    saveUserPermissionConfiguration
);
export { tracedSaveUserPermissionConfiguration as saveUserPermissionConfiguration };
