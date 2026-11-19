import { prisma } from "@/lib/prisma";

/**
 * 사용자 권한 부여
 */
export async function assignUserRole(
    userId: number,
    roleId: number
) {
    return prisma.user_roles.create({
        data: {
            user_id: userId,
            role_id: roleId,
        },
    });
}

/**
 * 사용자 권한 해제
 */
export async function removeUserRole(
    userId: number,
    roleId: number
) {
    return prisma.user_roles.delete({
        where: {
            user_id_role_id: {
                user_id: userId,
                role_id: roleId,
            },
        },
    });
}