import {
    isValidScheduleDateTime,
} from "./validation";

import {
    isScheduleReminderMinutes,
    type ScheduleReminderMinutes,
} from "./reminder-policy";

import {
    buildScheduleReminderPlan,
} from "./reminder-utils";

import {
    formatScheduleNotificationPeriod,
    type ScheduleNotificationInfo,
} from "./notification-utils";

import type {
    ClaimedNotificationJob,
} from "@/features/notification-jobs/types";

import {
    NOTIFICATION_TYPES,
    NOTIFICATION_SOURCE_TYPES,
} from "@/features/notifications/policy";

/**
 * 예약 작업에 저장한 일정 회차 정보
 *
 * 실제 발송 시에는 아래 값과 DB의 최신 일정 정보를 비교합니다.
 */
interface ScheduleReminderPayload {
    originalStartDt: string | null;
    occurrenceStartDt: string;
    minutes: ScheduleReminderMinutes;
}

/** 예약 작업 JSON의 필수 날짜 및 알림 시간 검증 */
export function readScheduleReminderPayload(
    value: unknown
): ScheduleReminderPayload | null {

    if (
        typeof value !== "object" ||
        value === null ||
        Array.isArray(value)
    ) {
        return null;
    }

    const record = value as Record<string, unknown>;
    const original = record.original_start_dt;
    const occurrence = record.occurrence_start_dt;
    const minutes = record.reminder_minutes;

    if (
        (original !== null && !isValidScheduleDateTime(original)) ||
        !isValidScheduleDateTime(occurrence) ||
        !isScheduleReminderMinutes(minutes)
    ) {
        return null;
    }

    return {
        originalStartDt: original === null
            ? null
            : new Date(original).toISOString(),
        occurrenceStartDt: new Date(occurrence).toISOString(),
        minutes,
    };
}

/**
 * 선점된 작업과 최신 일정 예약 정보의 일치 여부 검사
 *
 * 일정이 이동되었거나 알림 시간이 바뀌었다면
 * 이전 작업 정보로 발송하지 않습니다.
 * 발송 허용 종료 시각과 실제 실행 가능 시각도 재확인합니다.
 */
export function isCurrentScheduleReminderJob(
    claim: Pick<
        ClaimedNotificationJob,
        "jobKey" | "payload" | "scheduledDt" | "expireDt"
    >,
    scheduleStartDt: string,
    originalStartDt: string | null,
    occurrenceStartDt: string,
    minutes: ScheduleReminderMinutes,
    now: Date
): boolean {

    const payload = readScheduleReminderPayload(claim.payload);

    const plan = buildScheduleReminderPlan(
        scheduleStartDt,
        originalStartDt,
        occurrenceStartDt,
        minutes,
        now
    );

    if (
        !payload ||
        !plan ||
        payload.originalStartDt !== plan.payload.original_start_dt ||
        payload.occurrenceStartDt !== plan.payload.occurrence_start_dt ||
        payload.minutes !== minutes
    ) {
        return false;
    }

    return (
        claim.jobKey === plan.jobKey &&
        claim.scheduledDt.getTime() === plan.scheduledDt.getTime() &&
        claim.expireDt?.getTime() === plan.expireDt.getTime() &&
        plan.scheduledDt.getTime() <= now.getTime()
    );
}

/**
 * 일정 시작 알림 본문 구성
 *
 * 지연 실행되었을 때 실제 남은 시간을 잘못 전달하지 않도록
 * 설정된 알림 시간과 일정의 실제 시작·종료 시각을 표시합니다.
 */
export function buildScheduleReminderNotification(
    schedule: ScheduleNotificationInfo,
    originalStartDt: string | null,
    minutes: ScheduleReminderMinutes,
    userIds: readonly number[],
    now: Date
) {
    const subject = originalStartDt !== null
        ? `[반복 일정] ${schedule.schedule_title}`
        : schedule.schedule_title;

    const startTime = new Date(schedule.start_dt).getTime();

    const status = now.getTime() >= startTime
        ? "일정 시작 시간이 도래했습니다."
        : "예정된 일정이 있습니다.";

    const setting = minutes === 0
        ? "일정 시작 시"
        : minutes === 1440
            ? "1일 전"
            : minutes === 60
                ? "1시간 전"
                : `${minutes}분 전`;

    return {
        notificationType: NOTIFICATION_TYPES.SCHEDULE_REMINDER,
        title: "일정 시작 알림",
        message: `${subject}\n${status}\n${formatScheduleNotificationPeriod(schedule)}\n알림 설정: ${setting}`,
        sourceType: NOTIFICATION_SOURCE_TYPES.SCHEDULE,
        sourceId: schedule.schedule_id,
        targetPath: "/schedules",
        userIds,
        // 예약 발송은 시스템 처리이므로 감사 사원 ID는 NULL입니다.
        actorEmployeeId: null,
    };
}
