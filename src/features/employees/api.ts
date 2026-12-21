import type {
    Employee,
    EmployeeReference,
    EmployeeListItem,
    EmployeeRegistrationFilter,
} from "./types";

/**
 * 사원 목록 조건 조회 API 호출
 *
 * 검색어가 없으면 전체 사원을 조회합니다.
 *
 * @param keyword - 사번, 사원명 또는 로그인 ID 검색어
 * @param registrationStatus - 회원가입 상태 검색 조건
 * @returns 사원 목록 및 소속 부서 정보
 */
export async function getEmployeesApi(
    keyword: string = "",
    registrationStatus: EmployeeRegistrationFilter = "ALL"
): Promise<EmployeeListItem[]> {

    // 검색어를 URL 파라미터로 전달
    const params = new URLSearchParams();

    if (keyword) {
        params.set("keyword", keyword);
    }

    if (registrationStatus !== "ALL") {
        params.set("registrationStatus", registrationStatus);
    }

    const queryString = params.toString();

    // 사원 목록 조회 요청
    const response = await fetch(
        `/api/employees${queryString ? `?${queryString}` : ""}`
    );

    // 서버 응답 데이터 변환
    const result = await response.json();

    // API 오류 처리
    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "사원 목록 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 사원 기본 참조 조회 API
 *
 * GET /api/employees?mode=reference
 *
 * 사원 관리 메뉴 접근 권한과 별개로
 * 다른 업무 화면에서 필요한 기본 사원 정보를 조회합니다.
 *
 * 개인정보 및 관리용 상세 정보는 반환하지 않습니다.
 *
 * @returns 사원 기본 참조 정보 목록
 */
export async function getEmployeeReferencesApi():
    Promise<EmployeeReference[]> {

    // 사원 기본 참조 조회 요청
    const response = await fetch(
        "/api/employees?mode=reference"
    );

    // 서버 응답 데이터 변환
    const result = await response.json();

    // API 오류 처리
    if (!response.ok || !result.success) {
        throw new Error(
            result.message ||
            "사원 참조 정보 조회에 실패했습니다."
        );
    }

    // 사원 기본 참조 정보 반환
    return result.data;
}

/**
 * 사원 등록 API 호출
 *
 * POST /api/employees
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
export async function createEmployeeApi(
    employeeNumber: string,
    employeeName: string,
    departmentId: number,
    email: string | null,
    mobilePhone: string | null,
    birthDate: string | null,
    hireDate: string,
    employmentStatus: string
): Promise<Employee> {

    // 사원 등록 요청
    const response = await fetch("/api/employees", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            employee_number: employeeNumber,
            employee_name: employeeName,
            department_id: departmentId,
            email: email,
            mobile_phone: mobilePhone,
            birth_date: birthDate,
            hire_date: hireDate,
            employment_status: employmentStatus,
        }),
    });

    // 서버 응답 데이터 변환
    const result = await response.json();

    // API 오류 처리
    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "사원 등록에 실패했습니다."
        );
    }

    // 등록된 사원 기본 정보 반환
    return result.data;
}

/**
 * 사원 정보 수정 API 호출
 *
 * PUT /api/employees/{id}
 *
 * 개인정보 수정 처리 기준
 *
 * - string: 입력된 개인정보로 변경
 * - null: 기존 개인정보 삭제
 * - undefined: 기존 개인정보 유지
 *
 * @param employeeId - 수정할 사원 ID
 * @param employeeNumber - 사번
 * @param employeeName - 사원명
 * @param departmentId - 소속 부서 ID
 * @param email - 이메일
 * @param mobilePhone - 연락처
 * @param birthDate - 생년월일
 * @param hireDate - 입사일
 * @param employmentStatus - 재직 상태
 * @returns 수정된 사원 기본 정보
 */
export async function updateEmployeeApi(
    employeeId: number,
    employeeNumber: string,
    employeeName: string,
    departmentId: number,
    email: string | null | undefined,
    mobilePhone: string | null | undefined,
    birthDate: string | null | undefined,
    hireDate: string,
    employmentStatus: string
): Promise<Employee> {

    /**
     * 사원 수정 요청 데이터 구성
     *
     * 개인정보 값이 undefined인 경우
     * 해당 필드를 요청 데이터에서 제외합니다.
     */
    const requestBody = {
        employee_number: employeeNumber,
        employee_name: employeeName,
        department_id: departmentId,
        hire_date: hireDate,
        employment_status: employmentStatus,

        ...(email !== undefined
            ? { email }
            : {}),

        ...(mobilePhone !== undefined
            ? { mobile_phone: mobilePhone }
            : {}),

        ...(birthDate !== undefined
            ? { birth_date: birthDate }
            : {}),
    };

    // 사원 수정 요청
    const response = await fetch(`/api/employees/${employeeId}`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
    });

    // 서버 응답 데이터 변환
    const result = await response.json();

    // API 오류 처리
    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "사원 수정에 실패했습니다."
        );
    }

    // 수정된 사원 기본 정보 반환
    return result.data;
}

/**
 * 사원 정보 삭제 API 호출
 *
 * DELETE /api/employees/{id}
 *
 * @param employeeId - 삭제할 사원의 고유 ID
 * @returns 삭제된 사원 기본 정보
 */
export async function deleteEmployeeApi(
    employeeId: number
): Promise<Employee> {

    // 사원 삭제 요청
    const response = await fetch(`/api/employees/${employeeId}`, {
        method: "DELETE",
    });

    // 서버 응답 데이터 변환
    const result = await response.json();

    // API 오류 처리
    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "사원 삭제에 실패했습니다."
        );
    }

    // 삭제된 사원 기본 정보 반환
    return result.data;
}

/**
 * 사용자 계정 등록 가능 사원 조회 API
 *
 * GET /api/users/employee-references
 *
 * - 사용자 등록 권한(SYS_USER_CREATE) 필요
 * - 사용자 계정이 존재하지 않는 사원만 조회
 * - 개인정보 및 사용자 계정 정보 제외
 *
 * @returns 사용자 계정 미등록 사원 기본 정보 목록
 */
export async function getUnregisteredEmployeeReferencesApi():
    Promise<EmployeeReference[]> {

    // 사용자 계정 미등록 사원 조회 요청
    const response = await fetch(
        "/api/users/employee-references"
    );

    // 서버 응답 데이터 변환
    const result = await response.json();

    // API 오류 처리
    if (!response.ok || !result.success) {
        throw new Error(
            result.message ||
            "등록 가능 사원 목록 조회에 실패했습니다."
        );
    }

    // 사용자 계정 미등록 사원 기본 정보 반환
    return result.data;
}