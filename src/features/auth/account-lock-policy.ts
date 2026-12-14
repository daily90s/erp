/** 로그인 실패 제한 정책 (서버 기준) */
export const MAX_LOGIN_FAIL_COUNT = 5;
export const ADMIN_LOCK_DURATION_MINUTES = 10;

/**
 * 잠금 해제 시 공통 초기화 값
 * 마지막 로그인 실패 일시는 이력 확인을 위해 유지합니다.
 */
export const LOGIN_LOCK_RESET = {
    login_fail_count: 0,
    is_locked: false,
    locked_dt: null,
    lock_expire_dt: null,
} as const;
