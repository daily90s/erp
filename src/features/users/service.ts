import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";

/**
 * 사용자 목록 조회
 *
 * - 사원 정보 포함
 * - 사용자 권한 정보 포함
 * - 비밀번호 해시 제외
 */
export async function getUsers() {
    return prisma.users.findMany({
        select: {
            user_id: true,
            employee_id: true,
            login_id: true,
            is_active: true,
            last_login_dt: true,
            create_dt: true,
            employees: true,
            user_roles: {
                select: {
                    roles: {
                        select: {
                            role_id: true,
                            role_code: true,
                            role_name: true,
                        },
                    },
                },
            },
        },
        orderBy: {
            user_id: "desc",
        },
    });
}

/**
 * 사용자 계정 등록
 *
 * - 사원 ID와 로그인 ID를 연결
 * - 비밀번호는 bcrypt 해시로 저장
 * - 기본 활성화 상태로 생성
 */
export async function createUser(
    employeeId: number,
    loginId: string,
    password: string
) {
    const passwordHash = await bcrypt.hash(password, 12);

    return prisma.users.create({
        data: {
            employee_id: employeeId,
            login_id: loginId,
            password_hash: passwordHash,
            is_active: true,
        },
        select: {
            user_id: true,
            employee_id: true,
            login_id: true,
            is_active: true,
            create_dt: true,
        },
    });
}

/**
 * 사용자 계정 수정
 *
 * - 로그인 ID 변경
 * - 계정 활성화 여부 변경
 * - 비밀번호 및 권한은 별도 관리
 * - 마지막 활성 ADMIN 계정 비활성화 방지
 */
export async function updateUser(
    userId: number,
    loginId: string,
    isActive: boolean
) {
    return prisma.$transaction(async (tx) => {

        /**
         * 계정 비활성화 요청 시 관리자 보호 검사
         */
        if (!isActive) {
            const targetUser = await tx.users.findUnique({
                where: {
                    user_id: userId,
                },
                select: {
                    is_active: true,
                    user_roles: {
                        select: {
                            roles: {
                                select: {
                                    role_code: true,
                                },
                            },
                        },
                    },
                },
            });

            if (!targetUser) {
                throw new Error("존재하지 않는 사용자입니다.");
            }

            const isTargetAdmin = targetUser.user_roles.some(
                (userRole) => userRole.roles.role_code === "ADMIN"
            );

            /**
             * 활성 ADMIN 계정을 비활성화하는 경우
             */
            if (targetUser.is_active && isTargetAdmin) {
                const activeAdminCount = await tx.users.count({
                    where: {
                        is_active: true,
                        user_roles: {
                            some: {
                                roles: {
                                    role_code: "ADMIN",
                                },
                            },
                        },
                    },
                });

                if (activeAdminCount <= 1) {
                    throw new Error(
                        "마지막 관리자 계정은 비활성화할 수 없습니다."
                    );
                }
            }
        }

        /**
         * 사용자 정보 수정
         */
        return tx.users.update({
            where: {
                user_id: userId,
            },
            data: {
                login_id: loginId,
                is_active: isActive,
                update_dt: new Date(),
            },
            select: {
                user_id: true,
                employee_id: true,
                login_id: true,
                is_active: true,
                update_dt: true,
            },
        });
    });
}