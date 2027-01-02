import { incrementAuthCacheVersionForUser } from "@/lib/redis/cache-version";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";
import type { Prisma } from "@/generated/prisma/client";
import { getEffectivePermissions } from "@/features/permissions/effective/service";

import { withServiceLogging } from "@/lib/logging/service-logger";
import {
    capturePermissionSnapshots,
    prepareChangedPermissionMessages,
    PERMISSION_CHANGE_REASON,
} from "@/lib/integration/permission-send";


/**
 * 요청자 계정 및 관리자 권한 확인
 *
 * - 요청자 계정 존재 여부 확인
 * - 요청자 계정 활성 상태 확인
 * - 활성 ADMIN 시스템 권한 보유 여부 반환
 * - ADMIN 행 잠금 이후 호출
 *
 * @param tx Prisma 트랜잭션 객체
 * @param currentUserId 현재 로그인 사용자 ID
 * @returns ADMIN 권한 보유 여부
 */
async function validateRequester(
    tx: Prisma.TransactionClient,
    currentUserId: number
): Promise<boolean> {
    const requester = await tx.users.findUnique({
        where: {
            user_id: currentUserId,
        },
        select: {
            is_active: true,
            user_roles: {
                select: {
                    roles: {
                        select: {
                            role_code: true,
                            is_system: true,
                            use_yn: true,
                        },
                    },
                },
            },
        },
    });

    // 요청자 계정 유효성 검사
    if (!requester || !requester.is_active) {
        throw new Error("REQUESTER_INACTIVE");
    }

    // 활성 ADMIN 시스템 권한 보유 여부 반환
    return requester.user_roles.some(
        (userRole) =>
            userRole.roles.role_code === "ADMIN" &&
            userRole.roles.is_system &&
            userRole.roles.use_yn === "Y"
    );
}

/**
 * ADMIN 계정의 직접 ROLE 변경은 실제 ADMIN만 수행할 수 있습니다.
 * 호출자는 ADMIN 행 잠금을 획득한 트랜잭션을 전달합니다.
 */
async function protectAdminTarget(
    tx: Prisma.TransactionClient,
    userId: number,
    isAdmin: boolean
): Promise<void> {
    if (isAdmin) return;
    const protectedRole = await tx.user_roles.findFirst({
        where: { user_id: userId, roles: { role_code: "ADMIN", is_system: true } },
        select: { role_id: true },
    });
    if (protectedRole) throw new Error("ADMIN_PERMISSION_REQUIRED");
}

/**
 * 사용자 권한 관리 대상 사용자 목록 조회
 *
 * - 사용자 기본정보 및 소속 부서 조회
 * - 직접 부여된 권한 수 조회
 * - 기본 USER 권한은 권한 수에서 제외
 * - 상속받은 권한은 권한 수에서 제외
 * - 불필요한 개인정보 및 계정 보안정보 제외
 */
async function getUserRoleUsers() {
    const users = await prisma.users.findMany({
        select: {
            user_id: true,
            login_id: true,
            is_active: true,

            employees: {
                select: {
                    employee_id: true,
                    employee_number: true,
                    employee_name: true,
                    departments: {
                        select: {
                            department_id: true,
                            department_name: true,
                        },
                    },
                },
            },

            _count: {
                select: {
                    user_roles: {
                        where: {
                            roles: {
                                role_code: {
                                    not: "USER",
                                },
                            },
                        },
                    },
                },
            },
        },
        orderBy: {
            user_id: "desc",
        },
    });

    // 사용자 권한 관리 화면 전용 응답 구성
    return users.map(({ _count, ...user }) => ({
        ...user,
        role_count: _count.user_roles,
    }));
}

/**
 * 사용자별 보유 권한 조회
 *
 * - 사용자 존재 여부 확인
 * - 직접 부여된 권한만 조회
 * - 기본 USER 권한 제외
 * - 상속받은 권한 제외
 * - 비활성 권한도 조회 대상에 포함
 * - 권한 부여일 기준 오름차순 정렬
 *
 * @param userId 조회할 사용자 ID
 */
async function getUserRoles(userId: number) {
    // 사용자 존재 여부 확인
    const user = await prisma.users.findUnique({
        where: {
            user_id: userId,
        },
        select: {
            user_id: true,
        },
    });

    if (!user) {
        throw new Error("USER_NOT_FOUND");
    }

    // 사용자에게 직접 부여된 권한 조회
    return prisma.user_roles.findMany({
        where: {
            user_id: userId,
            roles: {
                role_code: {
                    not: "USER",
                },
            },
        },
        select: {
            role_id: true,
            create_dt: true,
            roles: {
                select: {
                    role_id: true,
                    role_code: true,
                    role_name: true,
                    use_yn: true,
                },
            },
        },
        orderBy: [
            {
                create_dt: "asc",
            },
            {
                role_id: "asc",
            },
        ],
    });
}

/**
 * 사용자 권한 부여 공통 처리
 *
 * - 호출자가 전달한 트랜잭션 사용
 * - 기본 USER 권한 보호
 * - ADMIN 권한 부여 제한
 * - 비활성 권한 부여 방지
 * - 중복 권한 부여 방지
 */
async function assignUserRoleWithTransaction(
    tx: Prisma.TransactionClient,
    userId: number,
    roleId: number,
    isAdmin: boolean
) {
    // 사용자 존재 여부 확인
    const user = await tx.users.findUnique({
        where: {
            user_id: userId,
        },
        select: {
            user_id: true,
        },
    });

    if (!user) {
        throw new Error("USER_NOT_FOUND");
    }

    // 부여할 권한 조회
    const role = await tx.roles.findUnique({
        where: {
            role_id: roleId,
        },
        select: {
            role_id: true,
            role_code: true,
            use_yn: true,
        },
    });

    if (!role) {
        throw new Error("ROLE_NOT_FOUND");
    }

    // 기본 USER 권한 수동 부여 방지
    if (role.role_code === "USER") {
        throw new Error("DEFAULT_ROLE_PROTECTED");
    }

    // ADMIN 권한은 관리자만 부여 가능
    if (role.role_code === "ADMIN" && !isAdmin) {
        throw new Error("ADMIN_PERMISSION_REQUIRED");
    }

    // 비활성 권한 부여 방지
    if (role.use_yn !== "Y") {
        throw new Error("ROLE_INACTIVE");
    }

    // 기존 권한 부여 여부 확인
    const existingUserRole =
        await tx.user_roles.findUnique({
            where: {
                user_id_role_id: {
                    user_id: userId,
                    role_id: roleId,
                },
            },
        });

    if (existingUserRole) {
        throw new Error("ROLE_ALREADY_ASSIGNED");
    }

    // 사용자 권한 부여
    return tx.user_roles.create({
        data: {
            user_id: userId,
            role_id: roleId,
        },
    });
}

/**
 * 사용자 단일 권한 부여
 *
 * - ADMIN 시스템 권한 행 잠금
 * - 요청자 계정 및 관리자 권한 확인
 * - 트랜잭션 내부 상세 기능 권한 재검증
 * - 공통 권한 부여 함수 호출
 */
async function assignUserRole(
    userId: number,
    roleId: number,
    currentUserId: number
) {
    return prisma.$transaction(async (tx) => {

        await lockAdminRole(tx);

        const isAdmin = await validateRequester(
            tx,
            currentUserId
        );

        await protectAdminTarget(tx, userId, isAdmin);

        // 요청자의 유효 권한 재조회
        const effectivePermissions =
            await getEffectivePermissions(currentUserId, tx);

        const permissionSet = new Set(
            effectivePermissions.permissions
        );

        // 사용자 권한 관리 조회 권한 검사
        if (!permissionSet.has("SYS_PERMISSION_USER_READ")) {
            throw new Error("ROLE_READ_FORBIDDEN");
        }

        // 권한 부여 기능 권한 검사
        if (!permissionSet.has("SYS_PERMISSION_USER_ASSIGN")) {
            throw new Error("ROLE_ASSIGN_FORBIDDEN");
        }

        // 실제 역할 부여 전 ITSM 권한 스냅샷을 확보합니다.
        const previousPermissions = await capturePermissionSnapshots(tx, {
            user_id: userId,
        });

        const result = await assignUserRoleWithTransaction(
            tx,
            userId,
            roleId,
            isAdmin
        );

        // 역할 변경 후 ITSM 권한 세 값이 달라진 경우에만 UPDATE를 기록합니다.
        await prepareChangedPermissionMessages(
            tx,
            previousPermissions,
            PERMISSION_CHANGE_REASON.USER_ROLE_ASSIGNED,
            currentUserId
        );

        // 단일 역할 부여와 캐시 버전 증가를 함께 커밋합니다.
        await incrementAuthCacheVersionForUser(tx, currentUserId);
        return result;
    });
}

/**
 * 사용자 권한 해제 공통 처리
 *
 * - 호출자가 전달한 트랜잭션 사용
 * - 기본 USER 권한 해제 방지
 * - ADMIN 권한 해제 제한
 * - 자신의 ADMIN 권한 해제 방지
 * - 마지막 활성 ADMIN 권한 보호
 */
async function removeUserRoleWithTransaction(
    tx: Prisma.TransactionClient,
    userId: number,
    roleId: number,
    currentUserId: number,
    isAdmin: boolean
) {
    // 해제할 권한 조회
    const role = await tx.roles.findUnique({
        where: {
            role_id: roleId,
        },
        select: {
            role_code: true,
        },
    });

    if (!role) {
        throw new Error("ROLE_NOT_FOUND");
    }

    // 기본 USER 권한 해제 방지
    if (role.role_code === "USER") {
        throw new Error("DEFAULT_ROLE_PROTECTED");
    }

    // ADMIN 권한은 관리자만 해제 가능
    if (role.role_code === "ADMIN" && !isAdmin) {
        throw new Error("ADMIN_PERMISSION_REQUIRED");
    }

    // 사용자 권한 부여 관계 확인
    const userRole = await tx.user_roles.findUnique({
        where: {
            user_id_role_id: {
                user_id: userId,
                role_id: roleId,
            },
        },
        select: {
            users: {
                select: {
                    is_active: true,
                },
            },
        },
    });

    if (!userRole) {
        throw new Error("USER_ROLE_NOT_FOUND");
    }

    // ADMIN 권한 해제 보호
    if (role.role_code === "ADMIN") {

        // 자신의 ADMIN 권한 해제 방지
        if (userId === currentUserId) {
            throw new Error("CANNOT_REMOVE_OWN_ADMIN");
        }

        // 마지막 활성 관리자 권한 해제 방지
        if (userRole.users.is_active) {

            const activeAdminCount =
                await tx.users.count({
                    where: {
                        is_active: true,
                        user_roles: {
                            some: {
                                roles: {
                                    role_code: "ADMIN",
                                    is_system: true,
                                    use_yn: "Y",
                                },
                            },
                        },
                    },
                });

            if (activeAdminCount <= 1) {
                throw new Error("LAST_ADMIN_PROTECTED");
            }
        }
    }

    // 사용자 권한 해제
    return tx.user_roles.delete({
        where: {
            user_id_role_id: {
                user_id: userId,
                role_id: roleId,
            },
        },
    });
}

/**
 * 사용자 단일 권한 해제
 *
 * - ADMIN 시스템 권한 행 잠금
 * - 요청자 계정 및 관리자 권한 확인
 * - 트랜잭션 내부 상세 기능 권한 재검증
 * - 공통 권한 해제 함수 호출
 */
async function removeUserRole(
    userId: number,
    roleId: number,
    currentUserId: number
) {
    return prisma.$transaction(async (tx) => {

        await lockAdminRole(tx);

        const isAdmin = await validateRequester(
            tx,
            currentUserId
        );

        await protectAdminTarget(tx, userId, isAdmin);

        // 요청자의 유효 권한 재조회
        const effectivePermissions =
            await getEffectivePermissions(currentUserId, tx);

        const permissionSet = new Set(
            effectivePermissions.permissions
        );

        // 사용자 권한 관리 조회 권한 검사
        if (!permissionSet.has("SYS_PERMISSION_USER_READ")) {
            throw new Error("ROLE_READ_FORBIDDEN");
        }

        // 권한 해제 기능 권한 검사
        if (!permissionSet.has("SYS_PERMISSION_USER_REMOVE")) {
            throw new Error("ROLE_REMOVE_FORBIDDEN");
        }

        // 역할 회수 이전의 권한 상태를 확보합니다.
        const previousPermissions = await capturePermissionSnapshots(tx, {
            user_id: userId,
        });

        const result = await removeUserRoleWithTransaction(
            tx,
            userId,
            roleId,
            currentUserId,
            isAdmin
        );

        // 권한 회수는 계정 비활성화가 아니라 권한 스냅샷 UPDATE입니다.
        await prepareChangedPermissionMessages(
            tx,
            previousPermissions,
            PERMISSION_CHANGE_REASON.USER_ROLE_REMOVED,
            currentUserId
        );

        // 단일 역할 해제와 캐시 버전 증가를 함께 커밋합니다.
        await incrementAuthCacheVersionForUser(tx, currentUserId);
        return result;
    });
}

/**
 * 사용자 권한 일괄 저장
 *
 * - 기존 권한 목록과 최종 권한 목록 비교
 * - 다른 요청에 의한 권한 변경 여부 확인
 * - 실제 변경된 권한만 부여 및 해제
 * - 부여 및 해제 기능 권한 개별 검증
 * - 기존 권한 보호 로직 재사용
 * - 전체 변경을 하나의 트랜잭션으로 처리
 * - 하나라도 실패하면 전체 롤백
 *
 * @param userId 대상 사용자 ID
 * @param originalRoleIds 최초 조회한 권한 ID 목록
 * @param targetRoleIds 최종 저장할 권한 ID 목록
 * @param currentUserId 현재 로그인 사용자 ID
 */
async function saveUserRoles(
    userId: number,
    originalRoleIds: number[],
    targetRoleIds: number[],
    currentUserId: number
) {
    return prisma.$transaction(async (tx) => {

        // ADMIN 시스템 권한 행 잠금
        await lockAdminRole(tx);

        // 요청자 계정 및 관리자 권한 확인
        const isAdmin = await validateRequester(
            tx,
            currentUserId
        );

        await protectAdminTarget(tx, userId, isAdmin);

        const effectivePermissions =
            await getEffectivePermissions(currentUserId, tx);

        const permissionSet = new Set(
            effectivePermissions.permissions
        );

        if (!permissionSet.has("SYS_PERMISSION_USER_READ")) {
            throw new Error("ROLE_READ_FORBIDDEN");
        }

        const canAssign = permissionSet.has("SYS_PERMISSION_USER_ASSIGN");
        const canRemove = permissionSet.has("SYS_PERMISSION_USER_REMOVE");

        if (!canAssign && !canRemove) {
            throw new Error("ROLE_CHANGE_FORBIDDEN");
        }

        // 대상 사용자 존재 여부 확인
        const user = await tx.users.findUnique({
            where: {
                user_id: userId,
            },
            select: {
                user_id: true,
            },
        });

        if (!user) {
            throw new Error("USER_NOT_FOUND");
        }

        // 중복 권한 ID 및 유효하지 않은 ID 검사
        for (const roleIds of [
            originalRoleIds,
            targetRoleIds,
        ]) {
            if (
                roleIds.some(
                    (roleId) =>
                        !Number.isSafeInteger(roleId) ||
                        roleId <= 0
                ) ||
                new Set(roleIds).size !== roleIds.length
            ) {
                throw new Error("INVALID_ROLE_IDS");
            }
        }

        // 현재 DB에 직접 부여된 권한 조회
        // 기본 USER 권한은 변경 대상에서 제외
        const currentUserRoles =
            await tx.user_roles.findMany({
                where: {
                    user_id: userId,
                    roles: {
                        role_code: {
                            not: "USER",
                        },
                    },
                },
                select: {
                    role_id: true,
                },
            });

        const currentRoleIds = currentUserRoles.map(
            (userRole) => userRole.role_id
        );

        const currentRoleSet = new Set(currentRoleIds);
        const originalRoleSet = new Set(originalRoleIds);
        const targetRoleSet = new Set(targetRoleIds);

        // 최초 조회 이후 다른 요청에서 권한을
        // 변경했는지 확인
        if (
            currentRoleSet.size !== originalRoleSet.size ||
            currentRoleIds.some(
                (roleId) => !originalRoleSet.has(roleId)
            )
        ) {
            throw new Error("USER_ROLES_CHANGED");
        }

        // 신규 부여 대상
        const rolesToAssign = targetRoleIds.filter(
            (roleId) => !currentRoleSet.has(roleId)
        );

        // 기존 권한 해제 대상
        const rolesToRemove = currentRoleIds.filter(
            (roleId) => !targetRoleSet.has(roleId)
        );

        // 권한 부여 기능 권한 검사
        if (rolesToAssign.length > 0 && !canAssign) {
            throw new Error("ROLE_ASSIGN_FORBIDDEN");
        }

        // 권한 해제 기능 권한 검사
        if (rolesToRemove.length > 0 && !canRemove) {
            throw new Error("ROLE_REMOVE_FORBIDDEN");
        }

        // 일괄 저장 전 권한 상태를 한 번만 조회합니다.
        const hasRoleChanges =
            rolesToAssign.length > 0 || rolesToRemove.length > 0;

        const previousPermissions = hasRoleChanges
            ? await capturePermissionSnapshots(tx, {
                user_id: userId,
            })
            : [];

        // 신규 권한 부여
        for (const roleId of rolesToAssign) {
            await assignUserRoleWithTransaction(
                tx,
                userId,
                roleId,
                isAdmin
            );
        }

        // 기존 권한 해제
        for (const roleId of rolesToRemove) {
            await removeUserRoleWithTransaction(
                tx,
                userId,
                roleId,
                currentUserId,
                isAdmin
            );
        }

        // 역할 부여와 회수가 모두 완료된 최종 권한만 한 번 송신합니다.
        // 중간 권한 상태나 변경이 없는 저장은 메시지를 생성하지 않습니다.
        if (hasRoleChanges) {
            await prepareChangedPermissionMessages(
                tx,
                previousPermissions,
                PERMISSION_CHANGE_REASON.USER_ROLES_CHANGED,
                currentUserId
            );

            // 일괄 저장은 실제 변경이 있는 경우 한 번만 버전을 증가시킵니다.
            await incrementAuthCacheVersionForUser(tx, currentUserId);
        }

        // 일괄 저장 결과 반환
        return {
            userId,
            assignedCount: rolesToAssign.length,
            removedCount: rolesToRemove.length,
            roleIds: targetRoleIds,
        };

    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetUserRoleUsers = withServiceLogging(
    "USER_ROLES",
    "getUserRoleUsers",
    getUserRoleUsers
);
export { tracedGetUserRoleUsers as getUserRoleUsers };

const tracedGetUserRoles = withServiceLogging(
    "USER_ROLES",
    "getUserRoles",
    getUserRoles
);
export { tracedGetUserRoles as getUserRoles };

const tracedAssignUserRole = withServiceLogging(
    "USER_ROLES",
    "assignUserRole",
    assignUserRole
);
export { tracedAssignUserRole as assignUserRole };

const tracedRemoveUserRole = withServiceLogging(
    "USER_ROLES",
    "removeUserRole",
    removeUserRole
);
export { tracedRemoveUserRole as removeUserRole };

const tracedSaveUserRoles = withServiceLogging(
    "USER_ROLES",
    "saveUserRoles",
    saveUserRoles
);
export { tracedSaveUserRoles as saveUserRoles };
