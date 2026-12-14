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
 * 현재 유효한 계정 잠금 상태
 *
 * - NORMAL: 잠금 상태가 아닌 계정
 * - PERMANENT: 영구 잠금 상태
 * - TEMPORARY: 일시적 잠금 상태
 *
 * 일시적 잠금 시간이 만료된 계정은
 * DB에 잠금 정보가 남아 있더라도
 * 현재 유효한 잠금 상태는 NORMAL로 처리합니다.
 *
 * 계정 활성 상태(is_active)와는 별도로 관리합니다.
 */
export type AccountLockStatus =
    | "NORMAL"
    | "PERMANENT"
    | "TEMPORARY";

/**
 * 관리자 전용 계정 관리 사용자 정보
 *
 * GET /api/admin/user-accounts 응답 기준
 *
 * - 기존 ERP 사용자 정보 타입 상속
 * - 로그인 실패 횟수 및 마지막 실패 일시 포함
 * - DB에 저장된 계정 잠금 정보 포함
 * - 서버에서 판정한 현재 유효 잠금 상태 포함
 * - 시스템 ADMIN 보호 여부 필수 제공
 *
 * 기존 사용자 관리 화면에서 사용하는 User 타입과
 * 계정 관리 전용 사용자 정보 타입을 분리합니다.
 */
export interface UserAccount extends User {

    /**
     * 시스템 ADMIN 보호 대상 여부
     *
     * 계정 관리 화면에서는 ADMIN 보호 정책을
     * 반드시 확인해야 하므로 필수 필드로 정의합니다.
     */
    is_protected_admin: boolean;

    /**
     * 연속 로그인 실패 횟수
     *
     * DB에 저장된 로그인 실패 횟수이며
     * 현재 정책에 따라 최대 5회까지 기록합니다.
     */
    login_fail_count: number;

    /**
     * 마지막 로그인 실패 일시
     *
     * 로그인 성공, 비밀번호 변경 및 재설정,
     * 관리자 잠금 해제 이후에도 기존 값을 유지합니다.
     *
     * 로그인 실패 이력이 없는 경우 null입니다.
     */
    last_login_fail_dt: string | null;

    /**
     * DB에 저장된 계정 잠금 여부
     *
     * 일시적 잠금 시간이 만료되었더라도
     * DB에 true 상태가 남아 있을 수 있습니다.
     *
     * 현재 유효한 잠금 상태는
     * account_lock_status를 기준으로 확인합니다.
     */
    is_locked: boolean;

    /**
     * 계정 잠금 시작 일시
     *
     * 잠금 정보가 없는 경우 null입니다.
     */
    locked_dt: string | null;

    /**
     * 계정 잠금 만료 일시
     *
     * - 영구 잠금: null
     * - 일시적 잠금: 잠금 만료 일시
     * - 잠금 정보 없음: null
     */
    lock_expire_dt: string | null;

    /**
     * 서버에서 판정한 현재 유효 계정 잠금 상태
     *
     * DB에 저장된 잠금 여부 및 잠금 만료 일시를
     * 기준으로 서버에서 계산한 상태입니다.
     *
     * 계정 관리 목록 조회 시점의 상태이며,
     * 실제 잠금 해제 요청 시에는 서버에서
     * 최신 잠금 상태를 다시 검증합니다.
     */
    account_lock_status: AccountLockStatus;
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