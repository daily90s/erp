import { prisma } from "@/lib/prisma";

/**
 * 사원 목록 조건 조회
 *
 * 사번 또는 사원명에 검색어가 포함된 사원을 조회합니다.
 * 검색어가 없으면 전체 사원을 조회합니다.
 *
 * @param keyword - 사번 또는 사원명 검색어
 * @returns 사원 목록 및 소속 부서 정보
 */
export async function getEmployees(keyword: string = "") {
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

        // 소속 부서 정보 함께 조회
        include: {
            departments: {
                select: {
                    department_id: true,
                    department_name: true,
                },
            },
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
 *
 * @param employeeNumber - 사번
 * @param employeeName - 사원명
 * @param departmentId - 소속 부서 ID
 * @param email - 이메일
 * @param mobilePhone - 휴대전화
 * @param birthDate - 생년월일 (YYYY-MM-DD 또는 null)
 * @param hireDate - 입사일 (YYYY-MM-DD)
 * @param employmentStatus - 재직 상태
 * @returns 등록된 사원 정보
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
    });
}

/**
 * 사원 정보 수정
 *
 * @param employeeId - 수정할 사원 ID
 * @param employeeNumber - 사번
 * @param employeeName - 사원명
 * @param departmentId - 부서 ID
 * @param email - 이메일
 * @param mobilePhone - 연락처
 * @param birthDate - 생년월일 (YYYY-MM-DD 또는 null)
 * @param hireDate - 입사일
 * @param employmentStatus - 재직 상태
 * @returns 수정된 사원 정보
 */
export async function updateEmployee(
    employeeId: number,
    employeeNumber: string,
    employeeName: string,
    departmentId: number,
    email: string | null,
    mobilePhone: string | null,
    birthDate: string | null,
    hireDate: string,
    employmentStatus: string
) {
    return prisma.employees.update({
        where: {
            employee_id: employeeId,
        },
        data: {
            employee_number: employeeNumber,
            employee_name: employeeName,
            department_id: departmentId,
            email,
            mobile_phone: mobilePhone,
            birth_date: birthDate
                ? new Date(`${birthDate}T00:00:00Z`)
                : null,
            hire_date: new Date(`${hireDate}T00:00:00Z`),
            employment_status: employmentStatus,
            update_dt: new Date(),
        },
    });
}

/**
 * 사원 정보 삭제
 *
 * @param employeeId - 삭제할 사원의 고유 ID (PK)
 * @returns 삭제된 사원 정보
 */
export async function deleteEmployee(employeeId: number) {
    return prisma.employees.delete({
        where: {
            employee_id: employeeId,
        },
    });
}