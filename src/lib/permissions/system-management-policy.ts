import { prisma } from "@/lib/database/prisma";
import type { Prisma } from "@/generated/prisma/client";

/**
 * 시스템 관리 권한 판단에 필요한 부서 정보
 */
type SystemManagementDepartment = {
    is_system_mgr: boolean;
    use_yn: string;
};

/**
 * 사용자의 시스템 관리 권한 판단 결과
 */
export type SystemManagementAccess = {

    // 직접 부여된 유효한 ADMIN ROLE 보유 여부
    isAdmin: boolean;

    // 소속 부서의 유효한 시스템 관리 권한 보유 여부
    isSystemManagementDepartment: boolean;

    // 최종 시스템 관리 영역 접근 가능 여부
    canAccessSystemManagement: boolean;
};

/**
 * 부서의 시스템 관리 권한 유효 여부 확인
 *
 * 다음 조건을 모두 충족해야 한다.
 *
 * - 사용 중인 부서(use_yn = Y)
 * - 시스템 관리 권한 허용(is_system_mgr = true)
 *
 * @param department - 부서 정보
 * @returns 부서의 시스템 관리 권한 유효 여부
 */
export function isSystemManagementDepartment(
    department: SystemManagementDepartment | null | undefined
): boolean {

    return (
        department?.use_yn === "Y" &&
        department.is_system_mgr === true
    );
}

/**
 * 사용자의 시스템 관리 권한 조회
 *
 * 시스템 관리 영역 접근 허용 조건
 *
 * 1. 직접 부여된 유효한 ADMIN ROLE 보유
 * 2. 시스템 관리 권한이 허용된 활성 부서 소속
 *
 * 위 조건 중 하나 이상을 충족하면 접근을 허용한다.
 *
 * - 비활성 사용자 및 존재하지 않는 사용자는 접근 불가
 * - ADMIN ROLE은 직접 부여된 시스템 ROLE만 인정
 * - ADMIN ROLE의 상속은 인정하지 않음
 * - ADMIN은 소속 부서의 사용 상태와 관계없이 접근 가능
 * - 부서 기반 시스템 관리 담당자에게 ADMIN ROLE을 부여하지 않음
 * - 권한 정보는 캐싱하지 않고 DB에서 조회
 * - 일반 DB 조회 및 트랜잭션 내부 조회 지원
 *
 * @param userId - 사용자 ID
 * @param db - DB 조회 객체 또는 트랜잭션 객체
 * @returns 시스템 관리 권한 판단 결과
 */
export async function getSystemManagementAccess(
    userId: number,
    db: Prisma.TransactionClient = prisma
): Promise<SystemManagementAccess> {

    // 사용자 계정 상태, 소속 부서 및 직접 부여된 ADMIN ROLE 조회
    const user = await db.users.findUnique({
        where: {
            user_id: userId,
        },
        select: {
            is_active: true,

            employees: {
                select: {
                    departments: {
                        select: {
                            is_system_mgr: true,
                            use_yn: true,
                        },
                    },
                },
            },

            user_roles: {
                where: {
                    roles: {
                        role_code: "ADMIN",
                        is_system: true,
                        use_yn: "Y",
                    },
                },
                select: {
                    role_id: true,
                },
            },
        },
    });

    // 존재하지 않거나 비활성화된 사용자 접근 차단
    if (!user || !user.is_active) {
        return {
            isAdmin: false,
            isSystemManagementDepartment: false,
            canAccessSystemManagement: false,
        };
    }

    // 직접 부여된 유효한 ADMIN ROLE 보유 여부
    const isAdmin = user.user_roles.length > 0;

    // 소속 부서의 시스템 관리 권한 유효 여부
    const hasSystemManagementDepartment =
        isSystemManagementDepartment(
            user.employees.departments
        );

    // 최종 시스템 관리 권한 반환
    return {
        isAdmin,
        isSystemManagementDepartment:
        hasSystemManagementDepartment,
        canAccessSystemManagement:
            isAdmin || hasSystemManagementDepartment,
    };
}