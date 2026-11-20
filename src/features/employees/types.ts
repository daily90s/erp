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

    email: string | null;
    mobile_phone: string | null;
    birth_date: string | null;
    hire_date: string;
    employment_status: string;

    // 공통 등록 및 수정 정보
    create_user?: number | null;
    create_dt?: string;
    update_user?: number | null;
    update_dt?: string | null;
}