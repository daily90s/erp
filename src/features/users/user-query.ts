import type { Prisma } from "@/generated/prisma/client";

/**
 * 사용자 목록 공통 조회 필드
 * - 일반 사용자 목록과 관리자 계정 목록에서 재사용
 * - 비밀번호 해시 및 인증 버전 제외
 */
export const USER_LIST_SELECT = {
    user_id: true,
    employee_id: true,
    login_id: true,
    is_active: true,
    last_login_dt: true,
    create_dt: true,

    // 사원 기본정보 및 소속 부서
    employees: {
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            department_id: true,
            departments: {
                select: {
                    department_id: true,
                    department_name: true,
                },
            },
        },
    },

    // 직접 부여된 권한 정보
    user_roles: {
        select: {
            create_dt: true,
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
        orderBy: [
            {
                create_dt: "asc",
            },
            {
                role_id: "asc",
            },
        ],
    },
} satisfies Prisma.usersSelect;

/**
 * 직접 부여된 시스템 ADMIN 보호 여부 판정
 * - 역할 사용 여부와 관계없이 보호 대상으로 분류
 */
export function isProtectedAdmin(user: {
    user_roles: { roles: { role_code: string; is_system: boolean } }[];
}): boolean {
    return user.user_roles.some(
        ({ roles }) => roles.role_code === "ADMIN" && roles.is_system
    );
}
