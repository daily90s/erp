import { prisma } from "@/lib/database/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { validateEmployeeBasicInfo } from "@/lib/validation";
import type { Profile } from "./types";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 내 정보 조회 공통 컬럼
 *
 * - 현재 로그인한 사용자의 계정 활성 상태 확인
 * - 사용자와 연결된 사원 정보 조회
 * - 소속 부서 정보 조회
 * - 개인 이메일 및 주소 정보 조회
 * - 로그인 ID, 비밀번호 해시 및 불필요한 개인정보 제외
 *
 * 내 정보 조회 및 수정 결과 반환 시
 * 동일한 조회 컬럼을 사용합니다.
 */
const profileSelect = {
    user_id: true,
    employee_id: true,
    is_active: true,

    employees: {
        select: {
            employee_number: true,
            employee_name: true,
            hire_date: true,
            employment_status: true,
            birth_date: true,
            mobile_phone: true,

            // 소속 부서 정보
            departments: {
                select: {
                    department_name: true,
                },
            },

            // 사원 기본정보
            employee_basic_info: {
                select: {
                    user_id: true,
                    personal_email: true,
                    postal_code: true,
                    address: true,
                    address_detail: true,
                },
            },
        },
    },
} as const satisfies Prisma.usersSelect;

/**
 * 내 정보 DB 조회 결과 타입
 *
 * - Prisma 조회 컬럼을 기준으로 타입 자동 추론
 * - 실제 조회 결과와 타입 선언의 불일치 방지
 */
type ProfileRecord = Prisma.usersGetPayload<{
    select: typeof profileSelect;
}>;

/**
 * 사원 기본정보 연결 관계 검증
 *
 * employee_basic_info는 employee_id를 기준으로
 * 사원 정보와 연결되어 있습니다.
 *
 * user_id는 사용자 계정과의 연결을 위해 사용하며,
 * 기존 관리자 등록 계정 등에서는 null일 수 있습니다.
 *
 * 다른 사용자 계정과 연결되어 있는 경우
 * 잘못된 개인정보 조회 및 수정을 방지하기 위해
 * 해당 작업을 중단합니다.
 *
 * @param user 내 정보 DB 조회 결과
 */
function validateProfileRelation(
    user: ProfileRecord
): void {
    const basicInfo =
        user.employees.employee_basic_info;

    if (
        basicInfo &&
        basicInfo.user_id !== null &&
        basicInfo.user_id !== user.user_id
    ) {
        throw new Error("PROFILE_RELATION_INVALID");
    }
}

/**
 * 내 정보 응답 데이터 변환
 *
 * - DB 컬럼명을 화면에서 사용하는 camelCase로 변환
 * - 날짜를 YYYY-MM-DD 형식으로 변환
 * - 미등록 개인정보는 null로 반환
 * - 내부 사용자 ID 및 사원 ID 제외
 * - 허용된 내 정보 항목만 반환
 *
 * @param user 내 정보 DB 조회 결과
 * @returns 내 정보 응답 데이터
 */
function mapProfile(
    user: ProfileRecord
): Profile {
    const employee = user.employees;
    const basicInfo = employee.employee_basic_info;

    return {
        // 사원 기본정보
        employeeNumber: employee.employee_number,
        employeeName: employee.employee_name,
        departmentName:
        employee.departments.department_name,

        // 인사 정보
        hireDate: employee.hire_date
            .toISOString()
            .slice(0, 10),

        employmentStatus: employee.employment_status,

        // 본인인증 관련 개인정보
        birthDate: employee.birth_date
            ? employee.birth_date
                .toISOString()
                .slice(0, 10)
            : null,

        mobilePhone: employee.mobile_phone,

        // 사용자가 직접 수정할 수 있는 개인정보
        personalEmail:
            basicInfo?.personal_email ?? null,

        postalCode:
            basicInfo?.postal_code ?? null,

        address:
            basicInfo?.address ?? null,

        addressDetail:
            basicInfo?.address_detail ?? null,
    };
}

/**
 * 현재 로그인한 사용자의 내 정보 조회
 *
 * - 서버에서 인증된 사용자 ID 사용
 * - 사용자 계정 존재 여부 확인
 * - 사용자 계정 활성 상태 재검증
 * - 사용자와 연결된 사원 정보 조회
 * - 사원 기본정보 연결 관계 검증
 * - 개인정보 미등록 계정 조회 허용
 * - 로그인 ID 및 비밀번호 정보 반환 제외
 *
 * 별도의 메뉴 접근 권한이나 상세 기능 권한 없이
 * 인증된 사용자가 자신의 정보를 조회할 수 있습니다.
 *
 * @param authenticatedUserId 인증된 사용자 ID
 * @returns 현재 로그인한 사용자의 내 정보
 */
async function getProfile(
    authenticatedUserId: number
): Promise<Profile> {

    /**
     * 현재 로그인 사용자 정보 조회
     *
     * 클라이언트에서 전달받은 사원 ID가 아닌
     * 서버에서 인증된 사용자 ID를 기준으로 조회합니다.
     */
    const user = await prisma.users.findUnique({
        where: {
            user_id: authenticatedUserId,
        },
        select: profileSelect,
    });

    /**
     * 사용자 계정 유효성 검사
     */
    if (!user || !user.is_active) {
        throw new Error("PROFILE_UNAUTHORIZED");
    }

    /**
     * 사원 기본정보 연결 관계 검증
     */
    validateProfileRelation(user);

    /**
     * 내 정보 응답 데이터 반환
     */
    return mapProfile(user);
}

/**
 * 현재 로그인한 사용자의 개인정보 수정
 *
 * - 서버에서 인증된 사용자 ID 사용
 * - 공통 개인정보 유효성 검사 적용
 * - 사용자 계정 활성 상태 재검증
 * - 사원 기본정보 연결 관계 검증
 * - 개인 이메일 및 주소 정보만 수정
 * - 개인정보 미등록 계정은 기본정보 생성
 * - 기존 개인정보 등록 계정은 기본정보 수정
 * - 실제 변경사항이 없는 경우 UPDATE 생략
 * - 공통 감사 메타데이터 기록
 * - 개인정보 수정 및 결과 조회를 트랜잭션으로 처리
 *
 * 사번, 사원명, 소속 부서, 생년월일,
 * 휴대전화 번호 등의 정보는 수정하지 않습니다.
 *
 * @param authenticatedUserId 인증된 사용자 ID
 * @param basicInfo 수정할 사원 기본정보
 * @returns 수정 완료된 내 정보
 */
async function updateProfile(
    authenticatedUserId: number,
    basicInfo: unknown
): Promise<Profile> {

    /**
     * 개인정보 정규화 및 유효성 검사
     *
     * - 입력 데이터 객체 및 속성 타입 검증
     * - 이메일 및 주소 앞뒤 공백 제거
     * - 필수 입력 여부 확인
     * - 이메일 및 우편번호 형식 검증
     * - 최대 입력 길이 검증
     * - 허용된 개인정보 항목만 추출
     *
     * 회원가입과 동일한 공통 검증 정책을 적용합니다.
     */
    const {
        personalEmail,
        postalCode,
        address,
        addressDetail,
    } = validateEmployeeBasicInfo(basicInfo);

    /**
     * 개인정보 수정 트랜잭션
     */
    return prisma.$transaction(async (tx) => {

        /**
         * 현재 로그인 사용자 계정 행 잠금
         *
         * - 개인정보 수정 중 계정 상태 변경 방지
         * - 동일 사용자의 동시 개인정보 수정 요청 직렬화
         * - 트랜잭션 종료 시 잠금 자동 해제
         *
         * ADMIN 권한 행에 대한 공통 잠금이 아닌
         * 현재 로그인 사용자의 계정 행만 잠급니다.
         */
        await tx.$queryRaw`
            SELECT user_id
            FROM users
            WHERE user_id = ${authenticatedUserId}
            FOR UPDATE
        `;

        /**
         * 현재 로그인 사용자 정보 조회
         *
         * 계정 행 잠금 획득 이후
         * 최신 사용자 및 사원 정보를 조회합니다.
         */
        const user = await tx.users.findUnique({
            where: {
                user_id: authenticatedUserId,
            },
            select: profileSelect,
        });

        /**
         * 사용자 계정 유효성 재검증
         *
         * API 인증 이후 계정이 비활성화된 경우에도
         * 개인정보 수정 작업을 중단합니다.
         */
        if (!user || !user.is_active) {
            throw new Error("PROFILE_UNAUTHORIZED");
        }

        /**
         * 사원 기본정보 연결 관계 검증
         */
        validateProfileRelation(user);

        /**
         * 인증된 사용자와 연결된 사원 ID 조회
         *
         * 요청 데이터에서 사원 ID를 받지 않습니다.
         */
        const employeeId = user.employee_id;

        /**
         * 기존 사원 기본정보 조회
         */
        const existingBasicInfo =
            user.employees.employee_basic_info;

        /**
         * 실제 개인정보 변경 여부 확인
         *
         * - 개인 이메일 변경 여부
         * - 우편번호 변경 여부
         * - 기본 주소 변경 여부
         * - 상세 주소 변경 여부
         * - 사용자 계정 연결 여부
         *
         * 개인정보가 동일하더라도 user_id가
         * 연결되어 있지 않으면 연결 정보를 갱신합니다.
         */
        const isChanged =
            !existingBasicInfo ||
            existingBasicInfo.user_id !== user.user_id ||
            existingBasicInfo.personal_email !== personalEmail ||
            existingBasicInfo.postal_code !== postalCode ||
            existingBasicInfo.address !== address ||
            existingBasicInfo.address_detail !== addressDetail;

        /**
         * 변경사항이 없는 경우 UPDATE 생략
         *
         * - 불필요한 DB UPDATE 방지
         * - 불필요한 감사 컬럼 변경 방지
         * - 기존 내 정보 반환
         */
        if (!isChanged) {
            return mapProfile(user);
        }

        /**
         * 개인정보 등록 및 수정 일시
         */
        const now = new Date();

        /**
         * 사원 기본정보 생성 또는 갱신
         *
         * - employee_id UNIQUE 컬럼 기준 처리
         * - 기존 기본정보가 없으면 CREATE
         * - 기존 기본정보가 있으면 UPDATE
         * - 인증된 사용자 계정 ID 연결
         * - 허용된 개인정보 4개 항목만 저장
         * - 휴대전화 번호 및 기타 개인정보 변경 제외
         * - 감사 컬럼에는 본인의 사원 ID 기록
         */
        await tx.employee_basic_info.upsert({
            where: {
                employee_id: employeeId,
            },

            create: {
                employee_id: employeeId,
                user_id: user.user_id,
                personal_email: personalEmail,
                postal_code: postalCode,
                address: address,
                address_detail: addressDetail,

                // 등록 감사 메타데이터
                create_user: employeeId,
                create_dt: now,
            },

            update: {
                user_id: user.user_id,
                personal_email: personalEmail,
                postal_code: postalCode,
                address: address,
                address_detail: addressDetail,

                // 수정 감사 메타데이터
                update_user: employeeId,
                update_dt: now,
            },
        });

        /**
         * 수정 완료된 내 정보 조회
         *
         * 동일한 트랜잭션 객체를 사용하여
         * 변경된 개인정보를 포함한 최신 정보를 조회합니다.
         */
        const updatedUser = await tx.users.findUnique({
            where: {
                user_id: authenticatedUserId,
            },
            select: profileSelect,
        });

        /**
         * 수정 결과 유효성 검사
         *
         * 정상적인 수정 결과를 조회하지 못한 경우
         * 오류를 발생시켜 트랜잭션을 롤백합니다.
         */
        if (!updatedUser || !updatedUser.is_active) {
            throw new Error("PROFILE_UNAUTHORIZED");
        }

        /**
         * 수정된 사원 기본정보 연결 관계 검증
         */
        validateProfileRelation(updatedUser);

        /**
         * 수정 완료된 내 정보 반환
         */
        return mapProfile(updatedUser);
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetProfile = withServiceLogging(
    "PROFILE",
    "getProfile",
    getProfile
);
export { tracedGetProfile as getProfile };

const tracedUpdateProfile = withServiceLogging(
    "PROFILE",
    "updateProfile",
    updateProfile
);
export { tracedUpdateProfile as updateProfile };
