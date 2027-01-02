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
 * 사용자 관리 화면 전용 사원 행
 *
 * - 사원 ID는 계정 존재 여부와 무관한 고유 행 식별자
 * - account가 null인 경우 실제 로그인 계정이 없는 상태
 * - 기존 User 타입은 계정 관리 및 역할 관리에서 그대로 사용
 */
export type UserManagementRow = User["employees"] & {
    registered_yn: string;
    account: User | null;
};

export type UserRegistrationStatus =
    | "REGISTERED"
    | "UNREGISTERED"
    | "INCONSISTENT";

export type UserRegistrationFilter = "ALL" | UserRegistrationStatus;

/**
 * 사원 회원가입 플래그와 실제 사용자 계정의 정합성을 확인합니다.
 * 불일치 데이터를 정상 가입 또는 미가입으로 표시하지 않습니다.
 */
export function getUserRegistrationStatus(
    row: UserManagementRow
): UserRegistrationStatus {
    if (row.registered_yn === "Y" && row.account !== null) {
        return "REGISTERED";
    }

    if (row.registered_yn === "N" && row.account === null) {
        return "UNREGISTERED";
    }

    return "INCONSISTENT";
}

/**
 * 사용자 수정 요청
 */
export interface UpdateUserRequest {
    is_active: boolean;
}
