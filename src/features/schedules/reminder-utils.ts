import {
    SCHEDULE_REMINDER_SETTINGS,
    type ScheduleReminderMinutes,
} from "./reminder-policy";

/** 밀리초 단위 시간 환산 기준 */
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * 반복 회차 예약 작업 조회 범위
 *
 * 시작 전 알림 시간만큼 범위를 확장하여 발송 예정일이
 * 앞으로 7일 이내인 반복 일정의 시작 시각을 포함합니다.
 */
export function getScheduleReminderWindow(
    now: Date,
    minutes: ScheduleReminderMinutes
) {
    return {
        from: new Date(
            now.getTime() -
            SCHEDULE_REMINDER_SETTINGS.START_GRACE_MINUTES * MINUTE_MS
        ),
        to: new Date(
            now.getTime() +
            SCHEDULE_REMINDER_SETTINGS.LOOKAHEAD_DAYS * DAY_MS +
            minutes * MINUTE_MS
        ),
    };
}

/**
 * 예약 작업 식별값
 *
 * 원본 일정과 반복의 최초 원본 회차는 SINGLE 키를 공유합니다.
 * 반복 설정을 켜거나 끌 때 이미 발송된 원본 알림이 중복 생성되지 않습니다.
 * 나머지 회차는 변경 전 원본 시작 일시를 키로 사용합니다.
 */
export function getScheduleReminderJobKey(
    scheduleStartDt: string,
    originalStartDt: string | null
): string {
    if (
        originalStartDt === null ||
        new Date(originalStartDt).getTime() === new Date(scheduleStartDt).getTime()
    ) {
        return "SINGLE";
    }

    return "OCCURRENCE:" + new Date(originalStartDt).toISOString();
}

/**
 * 일정 시작 일시로부터 발송 예약 정보 계산
 *
 * 종일 일정도 현재 일정 정책의 한국 시간 자정을 시작 시각으로 사용합니다.
 * 반복 회차를 이동하더라도 작업 키는 원본 회차를 기준으로 유지합니다.
 * 이미 발송 허용 시간이 지난 회차에 대해서는 새 작업을 생성하지 않습니다.
 */
export function buildScheduleReminderPlan(
    scheduleStartDt: string,
    originalStartDt: string | null,
    occurrenceStartDt: string,
    minutes: ScheduleReminderMinutes,
    now: Date
) {
    const start = new Date(occurrenceStartDt);
    const scheduledDt = new Date(start.getTime() - minutes * MINUTE_MS);
    const expireDt = new Date(
        start.getTime() +
        SCHEDULE_REMINDER_SETTINGS.START_GRACE_MINUTES * MINUTE_MS
    );

    if (
        !Number.isFinite(scheduledDt.getTime()) ||
        !Number.isFinite(expireDt.getTime()) ||
        scheduledDt.getUTCFullYear() < 1000 ||
        expireDt.getUTCFullYear() > 9999 ||
        expireDt.getTime() <= now.getTime()
    ) {
        return null;
    }

    return {
        jobKey: getScheduleReminderJobKey(
            scheduleStartDt,
            originalStartDt
        ),
        scheduledDt,
        expireDt,
        payload: {
            original_start_dt: originalStartDt === null
                ? null
                : new Date(originalStartDt).toISOString(),
            occurrence_start_dt: start.toISOString(),
            reminder_minutes: minutes,
        },
    };
}

/**
 * 반복 회차의 알림 계산에 필요한 최소 예외 정보
 */
interface ReminderOccurrenceException {
    original_start_dt: Date;
    exception_type: string;
    override_start_dt: Date | null;
}

/**
 * 원본 반복 시작 시각에 회차 예외를 적용합니다.
 *
 * 조회 기간 밖에서 기간 안으로 이동한 회차도 포함하고
 * 취소되거나 기간 밖으로 이동한 회차는 제외합니다.
 */
export function getReminderOccurrences(
    originalStarts: readonly string[],
    exceptions: readonly ReminderOccurrenceException[],
    from: Date,
    to: Date
) {
    const starts = new Map(
        originalStarts.map((start) => [start, start])
    );

    for (const exception of exceptions) {
        const key = exception.original_start_dt.toISOString();

        // 취소 또는 이동된 회차의 기존 시작 일시 제거
        starts.delete(key);

        if (
            exception.exception_type === "MODIFIED" &&
            exception.override_start_dt !== null
        ) {
            starts.set(
                key,
                exception.override_start_dt.toISOString()
            );
        }
    }

    return [...starts.entries()]
        .filter(([, start]) => {
            const time = new Date(start).getTime();

            return time >= from.getTime() && time < to.getTime();
        })
        .map(([originalStartDt, startDt]) => ({
            originalStartDt,
            startDt,
        }));
}
