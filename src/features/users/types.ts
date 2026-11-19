/**
 * 사용자에게 부여된 권한
 */
export interface UserRole {
    roles: {
        role_id: number;
        role_code: string;
        role_name: string;
    };
}

/**
 * ERP 사용자 정보
 *
 * GET /api/users 응답 기준
 */
export interface User {
    user_id: number;
    employee_id: number;
    login_id: string;
    is_active: boolean;
    last_login_dt: string | null;
    create_dt: string;

    employees: {
        employee_id: number;
        employee_number: string;
        employee_name: string;
    };

    user_roles: UserRole[];
}

/**
 * 사용자 등록 요청
 */
export interface CreateUserRequest {
    employee_id: number;
    login_id: string;
    password: string;
}

/**
 * 사용자 수정 요청
 */
export interface UpdateUserRequest {
    login_id: string;
    is_active: boolean;
}