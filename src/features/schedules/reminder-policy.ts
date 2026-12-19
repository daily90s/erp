/**
 * 일정 알림 설정값
 *
 * 0은 시작 시간 알림이며 NULL은 알림 안 함을 의미합니다.
 * 숫자형 분 단위 설정이므로 공통코드 대신 하나의 정책으로 관리합니다.
 */
export const SCHEDULE_REMINDER_MINUTES = [
    0,
    5,
    10,
    30,
    60,
    1440,
] as const;

export type ScheduleReminderMinutes =
    typeof SCHEDULE_REMINDER_MINUTES[number];

/** 화면에서 사용하는 분 단위 알림 시간 표시 명칭 */
export const SCHEDULE_REMINDER_LABELS: Record<ScheduleReminderMinutes, string> = {
    0: "일정 시작 시",
    5: "5분 전",
    10: "10분 전",
    30: "30분 전",
    60: "1시간 전",
    1440: "1일 전",
};

/**
 * 반복 일정 예약 작업 생성 정책
 *
 * 발송 예정일 기준 앞으로 7일만 예약 작업을 준비합니다.
 * 일정 시작 후 5분이 지나면 늦은 알림은 발송하지 않습니다.
 */
export const SCHEDULE_REMINDER_SETTINGS = {
    LOOKAHEAD_DAYS: 7,
    START_GRACE_MINUTES: 5,
} as const;

/** 서버 및 화면에서 동일하게 사용하는 알림 시간 검증 */
export function isScheduleReminderMinutes(
    value: unknown
): value is ScheduleReminderMinutes {
    return (
        typeof value === "number" &&
        SCHEDULE_REMINDER_MINUTES.some((minutes) => minutes === value)
    );
}
