/**
 * 사용자 권한 관리 화면의 사용자 목록 정보
 *
 * - 사용자 계정 기본정보
 * - 소속 사원 및 부서 정보
 * - 직접 부여된 권한 수
 */
export interface UserRoleUser {
    user_id: number;
    login_id: string;
    is_active: boolean;

    employees: {
        employee_id: number;
        employee_number: string;
        employee_name: string;

        departments: {
            department_id: number;
            department_name: string;
        } | null;
    };

    role_count: number;
}

/**
 * 사용자 권한 관리 화면의 권한 정보
 */
export interface UserRole {
    role_id: number;
    role_code: string;
    role_name: string;
    use_yn: string;
}

/**
 * 사용자에게 직접 부여된 권한 정보
 *
 * - 권한 부여일 포함
 * - 권한 상세정보 포함
 */
export interface UserAssignedRole {
    role_id: number;
    create_dt: string;
    roles: UserRole;
}