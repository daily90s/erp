import { prisma } from "@/lib/prisma";
import { lockAdminRole } from "@/lib/db-lock";
import type { Prisma } from "@/generated/prisma/client";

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
 * 사용자 권한 부여
 *
 * - ADMIN 시스템 권한 행 잠금
 * - 요청자 계정 활성 상태 재검증
 * - 사용자 존재 여부 확인
 * - 권한 존재 여부 확인
 * - ADMIN 권한은 관리자만 부여 가능
 * - 비활성 권한 부여 방지
 * - 중복 권한 부여 방지
 *
 * @param userId 권한을 부여할 사용자 ID
 * @param roleId 부여할 권한 ID
 * @param currentUserId 현재 로그인 사용자 ID
 */
export async function assignUserRole(
    userId: number,
    roleId: number,
    currentUserId: number
) {
    return prisma.$transaction(async (tx) => {

        /**
         * ADMIN 시스템 권한 행 잠금
         *
         * - 권한 부여 및 해제 요청 직렬화
         * - 계정 상태 변경과 동일한 잠금 사용
         */
        await lockAdminRole(tx);

        // 요청자 계정 및 관리자 권한 확인
        const isAdmin = await validateRequester(
            tx,
            currentUserId
        );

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
    });
}

/**
 * 사용자 권한 해제
 *
 * - ADMIN 시스템 권한 행 잠금
 * - 요청자 계정 활성 상태 재검증
 * - 사용자 권한 부여 관계 확인
 * - ADMIN 권한은 관리자만 해제 가능
 * - 기본 USER 권한 해제 금지
 * - 자신의 ADMIN 권한 해제 금지
 * - 마지막 활성 ADMIN 권한 해제 금지
 *
 * @param userId 권한을 해제할 사용자 ID
 * @param roleId 해제할 권한 ID
 * @param currentUserId 현재 로그인 사용자 ID
 */
export async function removeUserRole(
    userId: number,
    roleId: number,
    currentUserId: number
) {
    return prisma.$transaction(async (tx) => {

        /**
         * ADMIN 시스템 권한 행 잠금
         *
         * - 권한 부여 및 해제 요청 직렬화
         * - 계정 상태 변경과 동일한 잠금 사용
         */
        await lockAdminRole(tx);

        // 요청자 계정 및 관리자 권한 확인
        const isAdmin = await validateRequester(
            tx,
            currentUserId
        );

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

        /**
         * ADMIN 권한 해제 보호
         */
        if (role.role_code === "ADMIN") {

            // 자신의 ADMIN 권한 해제 방지
            if (userId === currentUserId) {
                throw new Error("CANNOT_REMOVE_OWN_ADMIN");
            }

            /**
             * 활성 관리자 권한 해제 시
             * 남아 있는 활성 관리자 수 확인
             */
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
    });
}