import { prisma } from "@/lib/prisma";

/**
 * 권한 목록 조회
 *
 * - 권한 코드 기준 오름차순 정렬
 */
export async function getRoles() {
    return prisma.roles.findMany({
        orderBy: {
            role_code: "asc",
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
export async function getAssignableRoles(isAdmin: boolean) {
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
 * - 일반 권한으로 등록
 * - 기본 사용 상태는 Y
 * - USER 권한 상속 관계 자동 생성
 * - 권한 생성 및 상속 관계 등록을
 *   하나의 트랜잭션으로 처리
 *
 * @param roleCode 권한 코드
 * @param roleName 권한명
 */
export async function createRole(
    roleCode: string,
    roleName: string
) {
    return prisma.$transaction(async (tx) => {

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
         * 신규 일반 권한 생성
         */
        const role = await tx.roles.create({
            data: {
                role_code: roleCode,
                role_name: roleName,
                is_system: false,
                use_yn: "Y",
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

        return role;
    });
}

/**
 * 권한 정보 수정
 *
 * - 존재하는 권한만 수정 가능
 * - 최초 등록된 권한 코드는 변경 불가
 * - 권한명 수정
 *
 * @param roleId 수정할 권한 ID
 * @param roleCode 기존 권한 코드
 * @param roleName 수정할 권한명
 */
export async function updateRole(
    roleId: number,
    roleCode: string,
    roleName: string
) {
    /**
     * 기존 권한 정보 조회
     */
    const role = await prisma.roles.findUnique({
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

    /**
     * 권한 코드 변경 방지
     */
    if (role.role_code !== roleCode) {
        throw new Error("ROLE_CODE_IMMUTABLE");
    }

    /**
     * 권한 정보 수정
     */
    return prisma.roles.update({
        where: {
            role_id: roleId,
        },
        data: {
            role_name: roleName,
            update_dt: new Date(),
        },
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
 */
export async function deleteRole(roleId: number) {
    return prisma.$transaction(async (tx) => {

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
        if (role.is_system) {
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
        return tx.roles.delete({
            where: {
                role_id: roleId,
            },
        });
    });
}