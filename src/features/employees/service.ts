import { prisma } from "@/lib/prisma";

/**
 * 사원 등록·수정·삭제 공통 반환 컬럼
 *
 * - 일반 사원 정보 반환
 * - 공통 감사 메타데이터 포함
 * - 이메일, 휴대전화, 생년월일 제외
 */
const employeeMutationSelect = {
    employee_id: true,
    employee_number: true,
    employee_name: true,
    department_id: true,
    hire_date: true,
    employment_status: true,
    create_user: true,
    create_dt: true,
    update_user: true,
    update_dt: true,
} as const;

/**
 * 사원 목록 조건 조회
 *
 * - 사번 또는 사원명으로 검색
 * - 기본 정보 및 공통 감사 메타데이터 조회
 * - 전체 조회 권한이 있는 경우에만 개인정보 조회
 *
 * @param keyword - 사번 또는 사원명 검색어
 * @param includePersonal - 개인정보 조회 허용 여부
 * @returns 사원 목록 및 소속 부서 정보
 */
export async function getEmployees(
    keyword: string = "",
    includePersonal: boolean = false
) {
    return prisma.employees.findMany({

        // 사번 또는 사원명 검색 조건
        where: keyword
            ? {
                OR: [
                    {
                        employee_number: {
                            contains: keyword,
                        },
                    },
                    {
                        employee_name: {
                            contains: keyword,
                        },
                    },
                ],
            }
            : undefined,

        select: {
            // 기본 사원 정보
            employee_id: true,
            employee_number: true,
            employee_name: true,
            department_id: true,
            hire_date: true,
            employment_status: true,

            // 개인정보 조회 권한에 따른 컬럼 제한
            email: includePersonal,
            mobile_phone: includePersonal,
            birth_date: includePersonal,

            // 소속 부서 정보
            departments: {
                select: {
                    department_id: true,
                    department_name: true,
                },
            },

            // 공통 감사 메타데이터
            create_user: true,
            create_dt: true,
            update_user: true,
            update_dt: true,
        },

        // 사원 ID 오름차순 정렬
        orderBy: {
            employee_id: "asc",
        },
    });
}

/**
 * 사원 등록
 *
 * 전달받은 사원 정보를 DB에 저장합니다.
 * 등록 결과에서는 개인정보를 제외합니다.
 *
 * @param employeeNumber - 사번
 * @param employeeName - 사원명
 * @param departmentId - 소속 부서 ID
 * @param email - 이메일
 * @param mobilePhone - 휴대전화
 * @param birthDate - 생년월일
 * @param hireDate - 입사일
 * @param employmentStatus - 재직 상태
 * @returns 등록된 사원 기본 정보
 */
export async function createEmployee(
    employeeNumber: string,
    employeeName: string,
    departmentId: number,
    email: string | null,
    mobilePhone: string | null,
    birthDate: string | null,
    hireDate: string,
    employmentStatus: string
) {
    return prisma.employees.create({
        data: {
            employee_number: employeeNumber,
            employee_name: employeeName,
            department_id: departmentId,
            email: email,
            mobile_phone: mobilePhone,
            birth_date: birthDate
                ? new Date(`${birthDate}T00:00:00Z`)
                : null,
            hire_date: new Date(`${hireDate}T00:00:00Z`),
            employment_status: employmentStatus,
        },

        // 개인정보를 제외한 등록 결과 반환
        select: employeeMutationSelect,
    });
}

/**
 * 사원 정보 수정
 *
 * - 기본 사원 정보 수정
 * - 개인정보 수정 권한에 따른 수정 컬럼 제한
 * - 전달되지 않은 개인정보는 기존 값 유지
 * - 수정 결과에서는 개인정보 제외
 *
 * @param employeeId - 수정할 사원 ID
 * @param employeeNumber - 사번
 * @param employeeName - 사원명
 * @param departmentId - 부서 ID
 * @param email - 이메일
 * @param mobilePhone - 연락처
 * @param birthDate - 생년월일
 * @param hireDate - 입사일
 * @param employmentStatus - 재직 상태
 * @param canUpdatePersonal - 개인정보 수정 허용 여부
 * @returns 수정된 사원 기본 정보
 */
export async function updateEmployee(
    employeeId: number,
    employeeNumber: string,
    employeeName: string,
    departmentId: number,
    email: string | null | undefined,
    mobilePhone: string | null | undefined,
    birthDate: string | null | undefined,
    hireDate: string,
    employmentStatus: string,
    canUpdatePersonal: boolean = false
) {
    // 개인정보 수정 권한 위반 차단
    if (
        !canUpdatePersonal &&
        (
            email !== undefined ||
            mobilePhone !== undefined ||
            birthDate !== undefined
        )
    ) {
        throw new Error("PERSONAL_UPDATE_FORBIDDEN");
    }

    return prisma.employees.update({
        where: {
            employee_id: employeeId,
        },

        data: {
            // 기본 사원 정보 수정
            employee_number: employeeNumber,
            employee_name: employeeName,
            department_id: departmentId,
            hire_date: new Date(`${hireDate}T00:00:00Z`),
            employment_status: employmentStatus,

            // 개인정보 수정 권한이 있는 경우에만 반영
            ...(canUpdatePersonal
                ? {
                    ...(email !== undefined
                        ? { email }
                        : {}),

                    ...(mobilePhone !== undefined
                        ? { mobile_phone: mobilePhone }
                        : {}),

                    ...(birthDate !== undefined
                        ? {
                            birth_date: birthDate
                                ? new Date(`${birthDate}T00:00:00Z`)
                                : null,
                        }
                        : {}),
                }
                : {}),

            // 수정 일시 기록
            update_dt: new Date(),
        },

        // 개인정보를 제외한 수정 결과 반환
        select: employeeMutationSelect,
    });
}

/**
 * 사원 정보 삭제
 *
 * 삭제 결과에서는 개인정보를 제외합니다.
 *
 * @param employeeId - 삭제할 사원의 고유 ID (PK)
 * @returns 삭제된 사원 기본 정보
 */
export async function deleteEmployee(employeeId: number) {
    return prisma.employees.delete({
        where: {
            employee_id: employeeId,
        },

        // 개인정보를 제외한 삭제 결과 반환
        select: employeeMutationSelect,
    });
}

/**
 * 사원 기본 참조 목록 조회
 *
 * - 다른 업무 화면에서 사원 선택 및 참조 시 사용
 * - 사원 관리용 전체 조회와 분리
 * - 일반 업무에 필요한 기본 정보만 반환
 * - 이메일, 연락처, 생년월일 등 개인정보 제외
 *
 * @returns 사원 기본 참조 목록
 */
export async function getEmployeeReferences() {
    return prisma.employees.findMany({
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            department_id: true,
        },

        orderBy: {
            employee_id: "asc",
        },
    });
}

/**
 * 사용자 계정 미등록 사원 목록 조회
 *
 * - 사용자 등록 화면에서 사원 선택 시 사용
 * - 사용자 계정이 존재하지 않는 사원만 조회
 * - 비활성화된 사용자 계정도 등록 대상에서 제외
 * - 개인정보 및 사용자 계정 정보는 반환하지 않음
 *
 * @returns 사용자 계정 미등록 사원 기본 정보 목록
 */
export async function getUnregisteredEmployeeReferences() {
    return prisma.employees.findMany({

        // 사용자 계정이 존재하지 않는 사원만 조회
        where: {
            users: {
                is: null,
            },
        },

        // 기본 참조 정보만 반환
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            department_id: true,
        },

        // 사원 ID 오름차순 정렬
        orderBy: {
            employee_id: "asc",
        },
    });
}