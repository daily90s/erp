/**
 * 공통 알림 정책
 * 알림 목록, 수신자 수, 팝업 및 조회 요청의 공통 제한값을 관리합니다.
 */
export const NOTIFICATION_SETTINGS = {
    PAGE_SIZE: 20,
    MAX_PAGE_SIZE: 50,
    MAX_RECIPIENTS: 5000,
    MAX_TOASTS: 3,
    TOAST_DURATION_MS: 5000,
    FALLBACK_REFRESH_MS: 60000,
    EVENT_DEBOUNCE_MS: 150,
    MAX_TITLE_LENGTH: 200,
    MAX_MESSAGE_LENGTH: 5000,
    MAX_CODE_LENGTH: 50,
    MAX_PATH_LENGTH: 255,
    MAX_ID: 2147483647,
} as const;

/**
 * 공통 알림 유형
 *
 * 업무 서비스에서 사용할 영문 식별값이며
 * 화면 표시 명칭은 NOTIFICATION_TYPE 공통코드에서 관리합니다.
 */
export const NOTIFICATION_TYPES = {
    SYSTEM: "SYSTEM",
    SCHEDULE_INVITATION: "SCHEDULE_INVITATION",
    SCHEDULE_UPDATED: "SCHEDULE_UPDATED",
    SCHEDULE_DELETED: "SCHEDULE_DELETED",
    SCHEDULE_REMINDER: "SCHEDULE_REMINDER",
} as const;

/**
 * 알림 원본 업무 구분
 *
 * source_id와 함께 원본 업무를 식별합니다.
 * 원본 업무가 없는 시스템 알림은 두 값을 모두 NULL로 저장합니다.
 */
export const NOTIFICATION_SOURCE_TYPES = {
    SCHEDULE: "SCHEDULE",
} as const;

/**
 * 내부 업무 경로만 허용한다.
 * URL 외부 이동, query/hash, 경로 인코딩 및 상대 경로는 현재 허용하지 않는다.
 */
export function isNotificationTargetPath(value: unknown): value is string {
    return typeof value === "string" &&
        value.length <= NOTIFICATION_SETTINGS.MAX_PATH_LENGTH &&
        /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(value);
}

/** MySQL INT 양수 식별값 검증 */
export function isNotificationId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) &&
        value > 0 && value <= NOTIFICATION_SETTINGS.MAX_ID;
}

/** 로그인 세션(브라우저 탭)별 팝업 중복 방지용 키 */
export function notificationSessionKey(userId: number): string {
    return `erp:notifications:session:${userId}`;
}

/** 정상 로그아웃 및 인증 무효화 때 이전 팝업 기준값 제거 */
export function clearNotificationSession(userId: number): void {
    try {
        sessionStorage.removeItem(notificationSessionKey(userId));
    } catch {
        // 저장소 사용이 제한되더라도 로그아웃은 정상 처리한다.
    }
}
