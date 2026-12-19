/**
 * 예약 알림 작업 유형
 *
 * 작업 실행기가 호출할 업무 처리 로직을 구분합니다.
 * 표시 명칭은 NOTIFICATION_JOB_TYPE 공통코드에서 관리합니다.
 */
export const NOTIFICATION_JOB_TYPES = {
    SCHEDULE_REMINDER: "SCHEDULE_REMINDER",
} as const;

/**
 * 예약 알림 작업 상태
 *
 * PENDING    : 최초 실행 또는 재시도 대기
 * PROCESSING : 작업 선점 후 처리 중
 * SENT       : 공통 알림 저장 완료
 * CANCELLED  : 업무 변경, 삭제, 만료 등에 따른 발송 취소
 * FAILED     : 재시도 한도 초과 등으로 최종 처리 실패
 *
 * 일시적인 실패는 FAILED로 확정하지 않고
 * 재시도 정책에 따라 PENDING 상태로 전환합니다.
 */
export const NOTIFICATION_JOB_STATUSES = {
    PENDING: "PENDING",
    PROCESSING: "PROCESSING",
    SENT: "SENT",
    CANCELLED: "CANCELLED",
    FAILED: "FAILED",
} as const;

/**
 * 공통 예약 알림 실행 정책
 *
 * 선점 시간은 한 작업의 실행 권한을 유지하는 시간입니다.
 * 최대 실패 횟수에는 실행 중 비정상 종료로 인한 선점 만료도 포함합니다.
 * 재시도는 기본 대기 시간의 두 배씩 증가합니다.
 */
export const NOTIFICATION_JOB_SETTINGS = {
    CLAIM_DURATION_MS: 120_000,
    MAX_FAILURE_COUNT: 3,
    RETRY_BASE_MS: 30_000,
    DEFAULT_BATCH_SIZE: 20,
    MAX_BATCH_SIZE: 100,
    MAX_KEY_LENGTH: 100,
    MAX_PAYLOAD_BYTES: 16_384,
    MAX_ERROR_LENGTH: 500,
} as const;

/**
 * 독립 예약 알림 실행기 설정
 *
 * 한 사이클이 완료된 뒤 다음 사이클을 진행하므로 중첩 실행하지 않습니다.
 * 반복 일정 보충은 작은 페이지로 나누어 발송 처리 사이에 실행합니다.
 */
export const NOTIFICATION_WORKER_SETTINGS = {
    POLL_INTERVAL_MS: 10_000,
    REFILL_INTERVAL_MS: 30 * 60_000,
    REFILL_PAGE_SIZE: 10,
    TRANSACTION_TIMEOUT_MS: 30_000,
} as const;
