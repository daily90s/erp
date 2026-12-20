import { prisma } from "@/lib/database/prisma";
import { redisCache } from "@/lib/redis/cache";

import {
    createUserProfileCache,
    type UserProfileIdentity,
    type UserProfileSummary,
} from "./user-profile-cache";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 현재 로그인 사용자의 사원 기본 정보 조회
 *
 * 기존 current-user API의 조회 범위와 동일하게
 * 사원명, 사번, 부서명만 조회합니다.
 * 호출 전에 공통 JWT 및 DB 인증 검사를 완료해야 합니다.
 */
async function loadUserProfile(
    identity: UserProfileIdentity
): Promise<UserProfileSummary | null> {

    const employee = await prisma.employees.findUnique({
        where: {
            employee_id: identity.employeeId,
        },
        select: {
            employee_name: true,
            employee_number: true,
            departments: {
                select: {
                    department_name: true,
                },
            },
        },
    });

    if (!employee) {
        return null;
    }

    return {
        userId: identity.userId,
        employeeId: identity.employeeId,
        employeeName: employee.employee_name,
        employeeNumber: employee.employee_number,
        departmentName: employee.departments.department_name,
    };
}

/**
 * 공통 사용자 기본 정보 조회 인스턴스
 *
 * DB에서 검증한 사용자 식별 정보 및 데이터 버전을 전달받습니다.
 * 인증 후 공통 조회 서비스(cache-read.ts)에서 현재 사용자 API에 연결합니다.
 */
export const getCachedUserProfile = createUserProfileCache(
    redisCache,
    loadUserProfile
);

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedLoadUserProfile = withServiceLogging(
    "AUTH",
    "loadUserProfile",
    loadUserProfile
);
export { tracedLoadUserProfile as loadUserProfile };
