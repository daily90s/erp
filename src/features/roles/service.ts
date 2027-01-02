import { incrementAuthCacheVersionForUser } from "@/lib/redis/cache-version";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";
import type { Prisma } from "@/generated/prisma/client";
import { getEffectivePermissions } from "@/features/permissions/effective/service";
import { getAffectedPermissionUserIds } from "@/features/permissions/affected-users";

import { withServiceLogging } from "@/lib/logging/service-logger";
import {
    capturePermissionSnapshots,
    prepareChangedPermissionMessages,
    PERMISSION_CHANGE_REASON,
} from "@/lib/integration/permission-send";


/**
 * 권한 관리 요청자 계정 및 유효 권한 검증
 *
 * - 요청자 계정 존재 및 활성 상태 확인
 * - 직접 부여된 활성 ADMIN 시스템 권한 확인
 * - 현재 유효 상세 기능 권한 조회
 * - 권한 조회 및 요청 기능 권한 검사
 * - ADMIN 행 잠금 이후 호출
 *
 * @param tx Prisma 트랜잭션 객체
 * @param currentUserId 현재 로그인 사용자 ID
 * @param requiredPermissions 필요한 상세 기능 권한
 */
async function validateRequester(
    tx: Prisma.TransactionClient,
    currentUserId: number,
    requiredPermissions: string[] = []
) {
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

    // 직접 부여된 활성 ADMIN 시스템 권한 확인
    const isAdmin = requester.user_roles.some(
        (userRole) =>
            userRole.roles.role_code === "ADMIN" &&
            userRole.roles.is_system &&
            userRole.roles.use_yn === "Y"
    );

    // 트랜잭션 내부에서 유효 권한 재조회
    const effectivePermissions =
        await getEffectivePermissions(currentUserId, tx);

    const permissions = effectivePermissions.permissions;

    // 권한 조회 권한 검사
    if (!permissions.includes("SYS_PERMISSION_BUSINESS_READ")) {
        throw new Error("ROLE_READ_FORBIDDEN");
    }

    // 요청 기능에 필요한 상세 기능 권한 검사
    if (
        !requiredPermissions.every(
            (permission) => permissions.includes(permission)
        )
    ) {
        throw new Error("ROLE_ACTION_FORBIDDEN");
    }

    return {
        isAdmin,
        permissions,
    };
}

/**
 * 권한 관리 목록 조회
 *
 * - 기본 USER 권한 제외
 * - ADMIN 및 업무 권한 조회
 * - 활성 및 비활성 권한 모두 조회
 * - 시스템 권한 우선 정렬
 * - 권한 코드 기준 오름차순 정렬
 */
async function getRoles() {
    return prisma.roles.findMany({
        where: {
            role_code: {
                not: "USER",
            },
        },
        select: {
            role_id: true,
            role_code: true,
            role_name: true,
            role_description: true,
            is_system: true,
            use_yn: true,
            create_dt: true,
            update_dt: true,
        },
        orderBy: [
            {
                is_system: "desc",
            },
            {
                role_code: "asc",
            },
        ],
    });
}

/**
 * 권한 상세 정보 조회
 *
 * - 권한 ID 기준 조회
 * - 기본 USER 권한 제외
 * - 활성 및 비활성 권한 모두 조회
 *
 * @param roleId 조회할 권한 ID
 */
async function getRoleById(roleId: number) {
    return prisma.roles.findFirst({
        where: {
            role_id: roleId,
            role_code: {
                not: "USER",
            },
        },
        select: {
            role_id: true,
            role_code: true,
            role_name: true,
            role_description: true,
            is_system: true,
            use_yn: true,
            create_dt: true,
            update_dt: true,
        },
    });
}

/**
 * 사용자에게 부여 가능한 권한 목록 조회
 *
 * - 기본 USER 권한 제외
 * - 활성화된 권한만 조회
 * - ADMIN 권한은 관리자에게만 제공
 * - 권한명 기준 오름차순 정렬
 * - 권한 부여에 필요한 정보만 반환
 *
 * @param isAdmin 요청자의 ADMIN 권한 보유 여부
 */
async function getAssignableRoles(isAdmin: boolean) {
    return prisma.roles.findMany({
        where: {
            use_yn: "Y",
            role_code: {
                notIn: isAdmin
                    ? ["USER"]
                    : ["USER", "ADMIN"],
            },
        },
        select: {
            role_id: true,
            role_code: true,
            role_name: true,
            use_yn: true,
        },
        orderBy: [
            {
                role_name: "asc",
            },
            {
                role_id: "asc",
            },
        ],
    });
}

/**
 * 신규 권한 등록
 *
 * - 업무 권한으로 등록
 * - 권한 설명 선택 입력
 * - 기본 사용 상태는 Y
 * - 요청자 계정 및 유효 권한 재검증
 * - ADMIN 행 잠금을 통한 권한 변경 요청 직렬화
 * - 시스템 권한 코드 등록 방지
 * - USER 권한 상속 관계 자동 생성
 * - 권한 생성 및 상속 관계 등록을
 *   하나의 트랜잭션으로 처리
 *
 * @param currentUserId 현재 로그인 사용자 ID
 * @param roleCode 권한 코드
 * @param roleName 권한명
 * @param roleDescription 권한 설명
 * @param useYn 사용 상태
 */
async function createRole(
    currentUserId: number,
    roleCode: string,
    roleName: string,
    roleDescription: string | null = null,
    useYn: "Y" | "N" = "Y"
) {
    return prisma.$transaction(async (tx) => {

        /**
         * 권한 변경 요청 직렬화
         */
        await lockAdminRole(tx);

        /**
         * 요청자 계정 및 권한 등록 권한 재검증
         */
        const { permissions } = await validateRequester(
            tx,
            currentUserId,
            ["SYS_PERMISSION_BUSINESS_CREATE"]
        );

        /**
         * 비활성 권한 등록 시 상태 변경 권한 재검증
         */
        if (
            useYn === "N" &&
            !permissions.includes("SYS_PERMISSION_BUSINESS_UPDATE_STATUS")
        ) {
            throw new Error("ROLE_STATUS_UPDATE_FORBIDDEN");
        }

        /**
         * 시스템 권한 코드 등록 방지
         */
        if (
            ["ADMIN", "USER"].includes(
                roleCode.toUpperCase()
            )
        ) {
            throw new Error("SYSTEM_ROLE_CODE");
        }

        /**
         * 기본 USER 권한 조회
         */
        const defaultRole = await tx.roles.findUnique({
            where: {
                role_code: "USER",
            },
            select: {
                role_id: true,
                is_system: true,
                use_yn: true,
            },
        });

        /**
         * 기본 USER 권한 유효성 검사
         */
        if (
            !defaultRole ||
            !defaultRole.is_system ||
            defaultRole.use_yn !== "Y"
        ) {
            throw new Error("DEFAULT_ROLE_NOT_AVAILABLE");
        }

        /**
         * 신규 업무 권한 생성
         */
        const role = await tx.roles.create({
            data: {
                role_code: roleCode,
                role_name: roleName,
                role_description: roleDescription,
                is_system: false,
                use_yn: useYn,
            },
        });

        /**
         * 기본 USER 권한 상속 관계 생성
         */
        await tx.role_inheritances.create({
            data: {
                role_id: role.role_id,
                inherited_role_id: defaultRole.role_id,
            },
        });

        // 신규 역할 및 기본 상속 관계 생성과 캐시 버전을 함께 커밋합니다.
        await incrementAuthCacheVersionForUser(tx, currentUserId);

        return role;

    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}

/**
 * 권한 정보 및 사용 상태 수정
 *
 * - 권한 코드 변경 불가
 * - 기본 USER 권한 수정 금지
 * - ADMIN 권한은 ADMIN 권한 보유자만 수정 가능
 * - 시스템 권한 사용 상태 변경 금지
 * - 실제 변경 항목별 상세 기능 권한 검사
 * - 사용 상태 변경 시 기존 매핑 유지
 * - 사용 상태 변경 시 영향받는 사용자 조회
 * - 실시간 권한 변경 이벤트 발행 대상 반환
 *
 * @param roleId 수정할 권한 ID
 * @param roleCode 기존 권한 코드
 * @param roleName 수정할 권한명
 * @param roleDescription 수정할 권한 설명
 * @param useYn 수정할 사용 상태
 * @param currentUserId 현재 로그인 사용자 ID
 */
async function updateRole(
    currentUserId: number,
    roleId: number,
    roleCode: string,
    roleName: string,
    roleDescription: string | null | undefined,
    useYn: "Y" | "N" | undefined
) {
    return prisma.$transaction(async (tx) => {

        // 권한 변경 요청 직렬화
        await lockAdminRole(tx);

        // 요청자 계정 및 유효 권한 재검증
        const { isAdmin, permissions } =
            await validateRequester(
                tx,
                currentUserId
            );

        /**
         * 기존 권한 정보 조회
         */
        const role = await tx.roles.findUnique({
            where: {
                role_id: roleId,
            },
        });

        if (!role) {
            throw new Error("ROLE_NOT_FOUND");
        }

        /**
         * 기본 USER 권한 수정 방지
         */
        if (role.role_code === "USER") {
            throw new Error("DEFAULT_ROLE_PROTECTED");
        }

        /**
         * ADMIN 권한 수정 보호
         */
        if (role.role_code === "ADMIN" && !isAdmin) {
            throw new Error("ADMIN_PERMISSION_REQUIRED");
        }

        /**
         * 권한 코드 변경 방지
         */
        if (role.role_code !== roleCode) {
            throw new Error("ROLE_CODE_IMMUTABLE");
        }

        /**
         * 미전달 항목은 기존 값 유지
         */
        const nextDescription =
            roleDescription === undefined
                ? role.role_description
                : roleDescription;

        const nextUseYn =
            useYn === undefined
                ? role.use_yn
                : useYn;

        /**
         * 실제 변경 항목 확인
         *
         * 권한명 및 설명 변경은 권한 정보 변경으로 처리하고,
         * 사용 상태 변경은 사용자 유효 권한에 영향을 주는
         * 변경으로 구분합니다.
         */
        const isInfoChanged =
            role.role_name !== roleName ||
            role.role_description !== nextDescription;

        const isStatusChanged =
            role.use_yn !== nextUseYn;

        /**
         * 권한 정보 수정 권한 검사
         */
        if (
            isInfoChanged &&
            !permissions.includes("SYS_PERMISSION_BUSINESS_UPDATE")
        ) {
            throw new Error("ROLE_UPDATE_FORBIDDEN");
        }

        /**
         * 시스템 권한 사용 상태 변경 방지
         */
        if (
            isStatusChanged &&
            (
                role.is_system ||
                role.role_code === "ADMIN"
            )
        ) {
            throw new Error("SYSTEM_ROLE_STATUS_PROTECTED");
        }

        /**
         * 사용 상태 변경 권한 검사
         */
        if (
            isStatusChanged &&
            !permissions.includes("SYS_PERMISSION_BUSINESS_UPDATE_STATUS")
        ) {
            throw new Error("ROLE_STATUS_UPDATE_FORBIDDEN");
        }

        /**
         * 변경사항이 없는 경우 기존 정보 반환
         *
         * 실제 DB 수정 및 영향 사용자 조회를 수행하지 않으며
         * 실시간 권한 변경 이벤트 발행 대상도 반환하지 않습니다.
         */
        if (!isInfoChanged && !isStatusChanged) {
            return {
                role,
                isStatusChanged: false,
                affectedUserIds: [],
            };
        }

        /**
         * ITSM 운영담당 역할의 사용 상태 변경 전 권한 스냅샷 조회
         *
         * - ITSM_OPERATOR는 직접 부여된 역할만 송신 대상으로 판단
         * - ADMIN 역할의 사용 상태 변경은 기존 정책에서 금지
         * - 다른 업무 역할 및 역할명 변경은 연계 값에 영향을 주지 않음
         */
        const previousPermissions =
            isStatusChanged && role.role_code === "ITSM_OPERATOR"
                ? await capturePermissionSnapshots(tx, {
                    user_roles: {
                        some: {
                            role_id: roleId,
                        },
                    },
                })
                : [];

        /**
         * 권한 정보 및 사용 상태 수정
         *
         * 기존 사용자, 메뉴, 상세 기능,
         * 권한 상속 매핑은 변경하지 않음
         */
        const updatedRole = await tx.roles.update({
            where: {
                role_id: roleId,
            },
            data: {
                ...(isInfoChanged
                    ? {
                        role_name: roleName,
                        role_description: nextDescription,
                    }
                    : {}),
                ...(isStatusChanged
                    ? {
                        use_yn: nextUseYn,
                    }
                    : {}),
                update_dt: new Date(),
            },
        });

        /**
         * 권한 사용 상태 변경의 영향을 받는 사용자 조회
         *
         * 공통 모듈의 getAffectedPermissionUserIds()
         * 함수를 사용하여 실시간 권한 갱신 대상을 조회합니다.
         *
         * - 해당 역할을 직접 부여받은 사용자 포함
         * - 해당 역할을 상속받는 역할의 사용자 포함
         * - 다단계 역할 상속 관계 반영
         * - 사용자 ID 중복 제거
         *
         * 권한 활성화 및 비활성화가 발생한 경우에만
         * 영향받는 사용자 ID를 조회합니다.
         *
         * 권한명 또는 설명만 변경된 경우에는
         * 사용자 유효 권한에 영향을 주지 않으므로
         * 불필요한 DB 조회를 수행하지 않습니다.
         *
         * 동일한 Prisma 트랜잭션 객체를 전달하여
         * 권한 수정과 영향 사용자 조회를
         * 하나의 트랜잭션 내부에서 처리합니다.
         */
        // ITSM 운영담당 역할의 사용 상태 변경을 직접 부여 사용자별로 기록합니다.
        // ERP 내부의 상속 역할 및 유효 권한 갱신 정책은 아래 기존 로직을 유지합니다.
        await prepareChangedPermissionMessages(
            tx,
            previousPermissions,
            PERMISSION_CHANGE_REASON.ROLE_STATUS_CHANGED,
            currentUserId
        );

        // 역할명이 아닌 실제 권한 사용 상태 변경에 대해 버전을 증가시킵니다.
        if (isStatusChanged) {
            await incrementAuthCacheVersionForUser(tx, currentUserId);
        }

        const affectedUserIds =
            isStatusChanged
                ? await getAffectedPermissionUserIds(
                    roleId,
                    tx
                )
                : [];

        /**
         * 권한 수정 결과 반환
         *
         * role:
         * 수정된 권한 정보
         *
         * isStatusChanged:
         * 실제 권한 사용 상태 변경 여부
         *
         * affectedUserIds:
         * 권한 변경의 영향을 받는 사용자 ID 목록
         *
         * Redis Pub/Sub 이벤트 발행 및 SSE 전송은
         * 트랜잭션 내부에서 직접 수행하지 않습니다.
         *
         * DB 트랜잭션이 정상적으로 완료된 이후
         * API에서 공통 이벤트 발행 함수를 호출합니다.
         */
        return {
            role: updatedRole,
            isStatusChanged,
            affectedUserIds,
        };

    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}

/**
 * 권한 삭제
 *
 * - 시스템 권한 삭제 금지
 * - 사용자에게 부여된 권한 삭제 금지
 * - 다른 권한이 상속 중인 권한 삭제 금지
 * - 메뉴 및 상세 기능 매핑 삭제
 * - 해당 권한의 상속 관계 삭제
 * - 모든 삭제 작업을 하나의 트랜잭션으로 처리
 *
 * @param roleId 삭제할 권한 ID
 * @param currentUserId 현재 로그인 사용자 ID
 */
async function deleteRole(
    currentUserId: number,
    roleId: number
) {
    return prisma.$transaction(async (tx) => {

        // 권한 변경 요청 직렬화
        await lockAdminRole(tx);

        // 요청자 계정 및 권한 삭제 권한 재검증
        await validateRequester(
            tx,
            currentUserId,
            ["SYS_PERMISSION_BUSINESS_DELETE"]
        );

        /**
         * 삭제 대상 권한 조회
         */
        const role = await tx.roles.findUnique({
            where: {
                role_id: roleId,
            },
        });

        if (!role) {
            throw new Error("ROLE_NOT_FOUND");
        }

        /**
         * 시스템 권한 삭제 방지
         */
        if (
            role.is_system ||
            ["ADMIN", "USER"].includes(role.role_code)
        ) {
            throw new Error("SYSTEM_ROLE_PROTECTED");
        }

        /**
         * 사용자 권한 부여 관계 확인
         */
        const userRoleCount = await tx.user_roles.count({
            where: {
                role_id: roleId,
            },
        });

        if (userRoleCount > 0) {
            throw new Error("ROLE_IN_USE");
        }

        /**
         * 다른 권한에서 상속 중인지 확인
         */
        const inheritedRoleCount =
            await tx.role_inheritances.count({
                where: {
                    inherited_role_id: roleId,
                },
            });

        if (inheritedRoleCount > 0) {
            throw new Error("ROLE_INHERITED");
        }

        /**
         * 상세 기능 권한 매핑 삭제
         */
        await tx.role_permissions.deleteMany({
            where: {
                role_id: roleId,
            },
        });

        /**
         * 메뉴 권한 매핑 삭제
         */
        await tx.role_menus.deleteMany({
            where: {
                role_id: roleId,
            },
        });

        /**
         * 해당 권한이 상속받는 관계 삭제
         */
        await tx.role_inheritances.deleteMany({
            where: {
                role_id: roleId,
            },
        });

        /**
         * 권한 삭제
         */
        const deletedRole = await tx.roles.delete({
            where: {
                role_id: roleId,
            },
        });

        // 역할 및 매핑 삭제와 캐시 버전 증가를 함께 커밋합니다.
        await incrementAuthCacheVersionForUser(tx, currentUserId);
        return deletedRole;

    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}

/**
 * 순환 상속 발생 여부 검사
 *
 * 상속 대상 권한에서 시작하여
 * 상속 관계를 재귀적으로 탐색
 *
 * @param roleId 현재 선택한 권한 ID
 * @param inheritedRoleId 상속 대상 권한 ID
 * @param inheritanceMap 전체 권한 상속 관계
 */
function hasCircularInheritance(
    roleId: number,
    inheritedRoleId: number,
    inheritanceMap: Map<number, number[]>
): boolean {

    const visited = new Set<number>();

    function traverse(currentRoleId: number): boolean {

        /**
         * 현재 선택한 권한에 도달하면
         * 순환 상속 발생
         */
        if (currentRoleId === roleId) {
            return true;
        }

        /**
         * 이미 탐색한 권한 제외
         */
        if (visited.has(currentRoleId)) {
            return false;
        }

        visited.add(currentRoleId);

        const inheritedRoleIds =
            inheritanceMap.get(currentRoleId) ?? [];

        return inheritedRoleIds.some(
            (id) => traverse(id)
        );
    }

    return traverse(inheritedRoleId);
}

/**
 * 상속 가능 권한 목록 조회
 *
 * - 시스템 권한 제외
 * - 자기 자신 제외
 * - 비활성 권한 제외
 * - 이미 상속 중인 권한 제외
 * - 순환 상속이 발생하는 권한 제외
 *
 * @param roleId 현재 선택한 권한 ID
 * @param db Prisma DB 또는 트랜잭션 객체
 */
async function getAvailableInheritanceRoles(
    roleId: number,
    db: Prisma.TransactionClient = prisma
) {
    /**
     * 선택한 권한 정보 조회
     */
    const role = await db.roles.findUnique({
        where: {
            role_id: roleId,
        },
        select: {
            role_id: true,
            role_code: true,
            is_system: true,
        },
    });

    if (!role) {
        throw new Error("ROLE_NOT_FOUND");
    }

    /**
     * 시스템 권한 상속 설정 방지
     */
    if (
        role.is_system ||
        ["ADMIN", "USER"].includes(role.role_code)
    ) {
        throw new Error("SYSTEM_ROLE_INHERITANCE_PROTECTED");
    }

    /**
     * 전체 권한 상속 관계 조회
     *
     * 비활성 권한의 상속 관계도 포함하여
     * 재활성화 시 발생할 수 있는 순환 상속 방지
     */
    const inheritances =
        await db.role_inheritances.findMany({
            select: {
                role_id: true,
                inherited_role_id: true,
            },
        });

    /**
     * 권한별 상속 관계 Map 구성
     */
    const inheritanceMap = new Map<number, number[]>();

    for (const inheritance of inheritances) {

        const inheritedIds =
            inheritanceMap.get(inheritance.role_id) ?? [];

        inheritedIds.push(
            inheritance.inherited_role_id
        );

        inheritanceMap.set(
            inheritance.role_id,
            inheritedIds
        );
    }

    /**
     * 현재 직접 상속 중인 권한 ID
     */
    const inheritedRoleIds = new Set(
        inheritanceMap.get(roleId) ?? []
    );

    /**
     * 상속 가능 업무 권한 조회
     */
    const roles = await db.roles.findMany({
        where: {
            is_system: false,
            use_yn: "Y",
            role_code: {
                notIn: ["ADMIN", "USER"],
            },
            role_id: {
                not: roleId,
            },
        },
        select: {
            role_id: true,
            role_code: true,
            role_name: true,
            use_yn: true,
        },
        orderBy: [
            {
                role_name: "asc",
            },
            {
                role_id: "asc",
            },
        ],
    });

    /**
     * 이미 상속 중인 권한 및
     * 순환 상속이 발생하는 권한 제외
     */
    return roles.filter((candidate) => {

        if (inheritedRoleIds.has(candidate.role_id)) {
            return false;
        }

        return !hasCircularInheritance(
            roleId,
            candidate.role_id,
            inheritanceMap
        );
    });
}

/**
 * 현재 상속 중인 권한 목록 조회
 *
 * - 직접 상속받는 권한만 조회
 * - 기본 USER 권한 제외
 * - ADMIN 권한 제외
 * - 비활성 권한도 기존 상속 관계 유지 시 포함
 *
 * @param roleId 현재 선택한 권한 ID
 * @param db Prisma DB 또는 트랜잭션 객체
 */
async function getInheritedRoles(
    roleId: number,
    db: Prisma.TransactionClient = prisma
) {
    /**
     * 선택한 권한 정보 조회
     */
    const role = await db.roles.findUnique({
        where: {
            role_id: roleId,
        },
        select: {
            role_id: true,
            role_code: true,
            is_system: true,
        },
    });

    if (!role) {
        throw new Error("ROLE_NOT_FOUND");
    }

    /**
     * 시스템 권한 상속 설정 방지
     */
    if (
        role.is_system ||
        ["ADMIN", "USER"].includes(role.role_code)
    ) {
        throw new Error("SYSTEM_ROLE_INHERITANCE_PROTECTED");
    }

    /**
     * 현재 직접 상속받는 권한 목록 조회
     */
    return db.roles.findMany({
        where: {
            is_system: false,
            role_code: {
                notIn: ["ADMIN", "USER"],
            },
            role_inheritances_role_inheritances_inherited_role_idToroles: {
                some: {
                    role_id: roleId,
                },
            },
        },
        select: {
            role_id: true,
            role_code: true,
            role_name: true,
            use_yn: true,
        },
        orderBy: [
            {
                role_name: "asc",
            },
            {
                role_id: "asc",
            },
        ],
    });
}

/**
 * 권한 상속 관계 일괄 저장
 *
 * - 시스템 권한 보호
 * - 기본 USER 상속 관계 유지
 * - 최초 조회 목록과 현재 DB 목록 비교
 * - 자기 자신에 대한 상속 방지
 * - 중복 및 순환 상속 방지
 * - 비활성 권한 신규 상속 방지
 * - 변경된 상속 관계만 추가 및 삭제
 * - 상속 관계 변경의 영향을 받는 사용자 조회
 * - 실시간 권한 변경 이벤트 발행 대상 반환
 * - 전체 작업 트랜잭션 처리
 *
 * @param roleId 상속 관계를 변경할 권한 ID
 * @param originalRoleIds 최초 조회한 상속 권한 ID 목록
 * @param targetRoleIds 최종 저장할 상속 권한 ID 목록
 * @param currentUserId 현재 로그인 사용자 ID
 */
async function saveRoleInheritances(
    currentUserId: number,
    roleId: number,
    originalRoleIds: number[],
    targetRoleIds: number[]
) {
    return prisma.$transaction(async (tx) => {

        // 권한 변경 요청 직렬화
        await lockAdminRole(tx);

        // 요청자 계정 및 상속 설정 권한 재검증
        await validateRequester(
            tx,
            currentUserId,
            ["SYS_PERMISSION_BUSINESS_UPDATE_INHERITANCE"]
        );

        /**
         * 상속 설정 대상 권한 조회
         */
        const role = await tx.roles.findUnique({
            where: {
                role_id: roleId,
            },
            select: {
                role_id: true,
                role_code: true,
                is_system: true,
            },
        });

        if (!role) {
            throw new Error("ROLE_NOT_FOUND");
        }

        /**
         * 시스템 권한 상속 설정 방지
         */
        if (
            role.is_system ||
            ["ADMIN", "USER"].includes(role.role_code)
        ) {
            throw new Error(
                "SYSTEM_ROLE_INHERITANCE_PROTECTED"
            );
        }

        /**
         * 권한 ID 목록 검증
         */
        const isValidRoleIds = (ids: number[]) =>
            Array.isArray(ids) &&
            ids.every(
                (id) =>
                    Number.isSafeInteger(id) &&
                    id > 0 &&
                    id <= 2147483647
            ) &&
            new Set(ids).size === ids.length;

        if (
            !isValidRoleIds(originalRoleIds) ||
            !isValidRoleIds(targetRoleIds)
        ) {
            throw new Error("INVALID_ROLE_IDS");
        }

        /**
         * 자기 자신에 대한 상속 방지
         */
        if (targetRoleIds.includes(roleId)) {
            throw new Error("SELF_INHERITANCE_FORBIDDEN");
        }

        /**
         * 현재 직접 상속 중인 업무 권한 조회
         *
         * 기본 USER 권한은 조회 및 변경 대상에서 제외
         */
        const currentRoles = await tx.roles.findMany({
            where: {
                is_system: false,
                role_code: {
                    notIn: ["ADMIN", "USER"],
                },
                role_inheritances_role_inheritances_inherited_role_idToroles: {
                    some: {
                        role_id: roleId,
                    },
                },
            },
            select: {
                role_id: true,
            },
        });

        const currentRoleIds = currentRoles.map(
            (role) => role.role_id
        );

        const currentRoleIdSet = new Set(currentRoleIds);
        const originalRoleIdSet = new Set(originalRoleIds);
        const targetRoleIdSet = new Set(targetRoleIds);

        /**
         * 최초 조회 이후 상속 관계 변경 여부 확인
         */
        const isSameOriginal =
            currentRoleIdSet.size === originalRoleIdSet.size &&
            currentRoleIds.every(
                (id) => originalRoleIdSet.has(id)
            );

        if (!isSameOriginal) {
            throw new Error("ROLE_INHERITANCES_CHANGED");
        }

        /**
         * 신규 상속 대상 권한 ID
         */
        const addedRoleIds = targetRoleIds.filter(
            (id) => !currentRoleIdSet.has(id)
        );

        /**
         * 상속 해제 대상 권한 ID
         */
        const removedRoleIds = currentRoleIds.filter(
            (id) => !targetRoleIdSet.has(id)
        );

        /**
         * 변경사항이 없는 경우
         *
         * 상속 관계 추가 및 삭제를 수행하지 않으며
         * 영향받는 사용자 조회도 수행하지 않습니다.
         *
         * 실시간 권한 변경 이벤트 발행 대상은
         * 빈 배열로 반환합니다.
         */
        if (
            addedRoleIds.length === 0 &&
            removedRoleIds.length === 0
        ) {
            return {
                role_id: roleId,
                added_count: 0,
                removed_count: 0,
                inherited_role_ids: currentRoleIds,
                affectedUserIds: [],
            };
        }

        /**
         * 신규 상속 대상 권한 검증
         */
        if (addedRoleIds.length > 0) {

            const addedRoles = await tx.roles.findMany({
                where: {
                    role_id: {
                        in: addedRoleIds,
                    },
                },
                select: {
                    role_id: true,
                    role_code: true,
                    is_system: true,
                    use_yn: true,
                },
            });

            /**
             * 존재하지 않는 권한 상속 방지
             */
            if (addedRoles.length !== addedRoleIds.length) {
                throw new Error("ROLE_NOT_FOUND");
            }

            for (const addedRole of addedRoles) {

                /**
                 * 시스템 권한 상속 방지
                 */
                if (
                    addedRole.is_system ||
                    ["ADMIN", "USER"].includes(
                        addedRole.role_code
                    )
                ) {
                    throw new Error(
                        "SYSTEM_ROLE_INHERITANCE_PROTECTED"
                    );
                }

                /**
                 * 비활성 권한 신규 상속 방지
                 */
                if (addedRole.use_yn !== "Y") {
                    throw new Error("ROLE_INACTIVE");
                }
            }
        }

        /**
         * 상속 해제 대상 삭제
         *
         * 변경된 상속 관계만 삭제하며
         * 기본 USER 상속 관계는 유지
         */
        if (removedRoleIds.length > 0) {
            await tx.role_inheritances.deleteMany({
                where: {
                    role_id: roleId,
                    inherited_role_id: {
                        in: removedRoleIds,
                    },
                },
            });
        }

        /**
         * 신규 상속 관계 순환 검사 및 추가
         */
        if (addedRoleIds.length > 0) {

            /**
             * 전체 권한 상속 관계 조회
             */
            const inheritances =
                await tx.role_inheritances.findMany({
                    select: {
                        role_id: true,
                        inherited_role_id: true,
                    },
                });

            /**
             * 권한별 상속 관계 Map 구성
             */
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

            /**
             * 순환 상속 발생 여부 검사
             */
            for (const inheritedRoleId of addedRoleIds) {

                if (
                    hasCircularInheritance(
                        roleId,
                        inheritedRoleId,
                        inheritanceMap
                    )
                ) {
                    throw new Error(
                        "CIRCULAR_INHERITANCE"
                    );
                }

                /**
                 * 신규 상속 관계를 Map에도 반영
                 */
                const inheritedIds =
                    inheritanceMap.get(roleId) ?? [];

                inheritedIds.push(inheritedRoleId);

                inheritanceMap.set(
                    roleId,
                    inheritedIds
                );
            }

            /**
             * 신규 상속 관계 일괄 등록
             */
            await tx.role_inheritances.createMany({
                data: addedRoleIds.map(
                    (inheritedRoleId) => ({
                        role_id: roleId,
                        inherited_role_id: inheritedRoleId,
                    })
                ),
            });
        }

        /**
         * 권한 상속 관계 변경의 영향을 받는 사용자 조회
         *
         * 공통 모듈의 getAffectedPermissionUserIds()
         * 함수를 사용하여 실시간 권한 갱신 대상을 조회합니다.
         *
         * 상속 관계가 변경된 역할을 기준으로
         * 해당 역할을 직접 부여받은 사용자와
         * 해당 역할을 간접적으로 상속받는 사용자를
         * 모두 조회합니다.
         *
         * 상속 대상 역할을 직접 보유한 사용자가 아닌
         * 상속 관계가 변경된 역할에 의존하는 사용자를
         * 이벤트 발행 대상으로 설정합니다.
         *
         * 변경사항이 없는 경우에는 앞에서 반환하므로
         * 실제 상속 관계 변경이 발생한 경우에만 실행됩니다.
         *
         * 동일한 Prisma 트랜잭션 객체를 전달하여
         * 상속 관계 저장과 영향 사용자 조회를
         * 하나의 트랜잭션 내부에서 처리합니다.
         */
        // 상속 관계 변경과 캐시 버전 증가를 동일 트랜잭션에서 처리합니다.
        await incrementAuthCacheVersionForUser(tx, currentUserId);

        const affectedUserIds =
            await getAffectedPermissionUserIds(
                roleId,
                tx
            );

        /**
         * 저장 결과 반환
         *
         * role_id:
         * 상속 관계를 변경한 역할 ID
         *
         * added_count:
         * 신규 상속 관계 등록 건수
         *
         * removed_count:
         * 기존 상속 관계 해제 건수
         *
         * inherited_role_ids:
         * 최종 상속 역할 ID 목록
         *
         * affectedUserIds:
         * 상속 관계 변경의 영향을 받는 사용자 ID 목록
         *
         * Redis Pub/Sub 이벤트 발행 및 SSE 전송은
         * 트랜잭션 내부에서 직접 수행하지 않습니다.
         *
         * DB 트랜잭션이 정상적으로 완료된 이후
         * API에서 공통 이벤트 발행 함수를 호출합니다.
         */
        return {
            role_id: roleId,
            added_count: addedRoleIds.length,
            removed_count: removedRoleIds.length,
            inherited_role_ids: targetRoleIds,
            affectedUserIds,
        };
    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}

/**
 * 권한 상속 설정 정보 통합 조회
 *
 * - 상속 가능 권한 목록 조회
 * - 현재 상속받는 권한 목록 조회
 * - 동일한 트랜잭션 및 DB 스냅샷 사용
 *
 * @param roleId 현재 선택한 권한 ID
 */
async function getRoleInheritances(
    roleId: number
) {
    return prisma.$transaction(async (tx) => {

        const availableRoles =
            await getAvailableInheritanceRoles(
                roleId,
                tx
            );

        const inheritedRoles =
            await getInheritedRoles(
                roleId,
                tx
            );

        return {
            available_roles: availableRoles,
            inherited_roles: inheritedRoles,
        };

    }, {
        isolationLevel: "RepeatableRead",
        maxWait: 10000,
        timeout: 30000,
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetRoles = withServiceLogging(
    "ROLES",
    "getRoles",
    getRoles
);
export { tracedGetRoles as getRoles };

const tracedGetRoleById = withServiceLogging(
    "ROLES",
    "getRoleById",
    getRoleById
);
export { tracedGetRoleById as getRoleById };

const tracedGetAssignableRoles = withServiceLogging(
    "ROLES",
    "getAssignableRoles",
    getAssignableRoles
);
export { tracedGetAssignableRoles as getAssignableRoles };

const tracedCreateRole = withServiceLogging(
    "ROLES",
    "createRole",
    createRole
);
export { tracedCreateRole as createRole };

const tracedUpdateRole = withServiceLogging(
    "ROLES",
    "updateRole",
    updateRole
);
export { tracedUpdateRole as updateRole };

const tracedDeleteRole = withServiceLogging(
    "ROLES",
    "deleteRole",
    deleteRole
);
export { tracedDeleteRole as deleteRole };

const tracedGetAvailableInheritanceRoles = withServiceLogging(
    "ROLES",
    "getAvailableInheritanceRoles",
    getAvailableInheritanceRoles
);
export { tracedGetAvailableInheritanceRoles as getAvailableInheritanceRoles };

const tracedGetInheritedRoles = withServiceLogging(
    "ROLES",
    "getInheritedRoles",
    getInheritedRoles
);
export { tracedGetInheritedRoles as getInheritedRoles };

const tracedSaveRoleInheritances = withServiceLogging(
    "ROLES",
    "saveRoleInheritances",
    saveRoleInheritances
);
export { tracedSaveRoleInheritances as saveRoleInheritances };

const tracedGetRoleInheritances = withServiceLogging(
    "ROLES",
    "getRoleInheritances",
    getRoleInheritances
);
export { tracedGetRoleInheritances as getRoleInheritances };
