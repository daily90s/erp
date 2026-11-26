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
 *
 * - 자신의 ADMIN 권한 해제 금지
 * - 마지막 ADMIN 권한 해제 금지
 */
export async function removeUserRole(
    userId: number,
    roleId: number,
    currentUserId: number
) {
    return prisma.$transaction(async (tx) => {

        /**
         * 해제하려는 권한 정보 조회
         */
        const role = await tx.roles.findUnique({
            where: {
                role_id: roleId,
            },
        });

        if (!role) {
            throw new Error("존재하지 않는 권한입니다.");
        }

        /**
         * ADMIN 권한 해제 시 보호 정책 적용
         */
        if (role.role_code === "ADMIN") {

            /**
             * 자신의 ADMIN 권한 해제 방지
             */
            if (userId === currentUserId) {
                throw new Error(
                    "자신의 관리자 권한은 해제할 수 없습니다."
                );
            }

            /**
             * 현재 ADMIN 권한 보유자 수 조회
             */
            const adminCount = await tx.user_roles.count({
                where: {
                    role_id: roleId,
                },
            });

            /**
             * 마지막 ADMIN 권한 해제 방지
             */
            if (adminCount <= 1) {
                throw new Error(
                    "마지막 관리자 권한은 해제할 수 없습니다."
                );
            }
        }

        /**
         * 사용자 권한 해제
         */
        return tx.user_roles.delete({
            where: {
                user_id_role_id: {
                    user_id: userId,
                    role_id: roleId,
                },
            },
        });
    });
}