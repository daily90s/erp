import { prisma } from "@/lib/prisma";

/**
 * 전체 권한 목록 조회
 *
 * 권한 코드 기준 오름차순 정렬
 */
export async function getRoles() {
    return prisma.roles.findMany({
        orderBy: {
            role_code: "asc",
        },
    });
}

/**
 * 권한 등록
 */
export async function createRole(
    roleCode: string,
    roleName: string
) {
    return prisma.roles.create({
        data: {
            role_code: roleCode,
            role_name: roleName,
        },
    });
}

/**
 * 권한 수정
 */
export async function updateRole(
    roleId: number,
    roleCode: string,
    roleName: string
) {
    return prisma.roles.update({
        where: {
            role_id: roleId,
        },
        data: {
            role_code: roleCode,
            role_name: roleName,
            update_dt: new Date(),
        },
    });
}

/**
 * 권한 삭제
 *
 * - 사용자에게 부여된 권한은 삭제 불가
 * - 사용 중이지 않은 권한만 삭제
 */
export async function deleteRole(roleId: number) {
    return prisma.$transaction(async (tx) => {
        const role = await tx.roles.findUnique({
            where: { role_id: roleId },
        });

        if (!role) {
            throw new Error("ROLE_NOT_FOUND");
        }

        const assignedCount = await tx.user_roles.count({
            where: { role_id: roleId },
        });

        if (assignedCount > 0) {
            throw new Error("ROLE_IN_USE");
        }

        return tx.roles.delete({
            where: { role_id: roleId },
        });
    });
}