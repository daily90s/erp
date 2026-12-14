/**
 * 사용자에게 직접 부여된 권한
 */
export interface UserRole {
    create_dt: string;

    roles: {
        role_id: number;
        role_code: string;
        role_name: string;
        use_yn: string;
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
    /** 서버에서 판정한 시스템 ADMIN 보호 여부 (목록 응답 기준) */
    is_protected_admin?: boolean;
    last_login_dt: string | null;
    create_dt: string;

    employees: {
        employee_id: number;
        employee_number: string;
        employee_name: string;
        department_id: number;

        departments: {
            department_id: number;
            department_name: string;
        } | null;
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
    is_active: boolean;
}
