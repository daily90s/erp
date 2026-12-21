/**
 * 사원 정보 타입
 *
 * employees 테이블 및 소속 부서 정보를 정의합니다.
 */
export interface Employee {
    employee_id: number;
    employee_number: string;
    employee_name: string;
    department_id: number;

    // 소속 부서 정보
    departments?: {
        department_id: number;
        department_name: string;
    };

    email?: string | null;
    mobile_phone?: string | null;
    birth_date?: string | null;
    hire_date: string;
    employment_status: string;

    // 공통 등록 및 수정 정보
    create_user?: number | null;
    create_dt?: string;
    update_user?: number | null;
    update_dt?: string | null;
}

/**
 * 사원 관리 목록 전용 타입
 *
 * 가입 상태는 읽기 전용이며 로그인 ID는 전체 조회 권한이 있는 경우만 반환합니다.
 * 등록/수정 API 및 기본 참조 조회 응답 타입은 변경하지 않습니다.
 */
export interface EmployeeListItem extends Employee {
    registered_yn: string;
    login_id?: string | null;
}

/** 사원 회원가입 상태 검색 조건 */
export type EmployeeRegistrationFilter = "ALL" | "Y" | "N";

/**
 * 사원 기본 참조 조회 타입
 *
 * 다른 업무 화면에서 사원을 선택하거나
 * 참조할 때 사용하는 최소한의 사원 정보입니다.
 */
export interface EmployeeReference {
    employee_id: number;
    employee_number: string;
    employee_name: string;
    department_id: number;
}