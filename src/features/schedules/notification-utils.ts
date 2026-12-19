import {
    NOTIFICATION_TYPES,
} from "@/features/notifications/policy";

import {
    CALENDAR_SETTINGS,
} from "./schedule-policy";

import type {
    Schedule,
} from "./types";

/**
 * 일정 알림에 사용하는 최소 일정 정보
 *
 * 제목과 시작/종료 정보만 알림 본문에 표시하며
 * 장소 및 상세 내용은 권한 검증을 거친 일정 상세 화면에서 확인합니다.
 */
export type ScheduleNotificationInfo = Pick<
    Schedule,
    "schedule_id" |
    "schedule_title" |
    "start_dt" |
    "end_dt" |
    "is_all_day"
>;

/** 발송할 즉시 알림 유형 */
export type ScheduleNotificationAction =
    | "INVITATION"
    | "UPDATED"
    | "DELETED"
    | "REMOVED";

/**
 * 일정 수정 전후 참석자 차이 계산
 *
 * 새 참석자, 유지된 참석자 및 제외된 참석자를 서로 구분하여
 * 동일 사용자에게 중복 알림을 저장하지 않습니다.
 */
export function getScheduleAttendeeChanges(
    previous: readonly number[],
    next: readonly number[]
) {
    const before = new Set(previous);
    const after = new Set(next);

    return {
        added: [...after].filter((id) => !before.has(id)),
        retained: [...after].filter((id) => before.has(id)),
        removed: [...before].filter((id) => !after.has(id)),
    };
}

/**
 * 기존 참석자에게 변경 알림을 발송할 실제 업무 변경 여부
 *
 * 제목, 시작/종료, 종일 여부, 장소, 내용, 반복 규칙을 확인합니다.
 * 색상이나 알림 시간 변경은 표시·예약 정책 변경으로 처리하여
 * 참석자에게 별도의 즉시 변경 알림을 발송하지 않습니다.
 */
export function hasScheduleNotificationChanges(
    previous: Pick<
        Schedule,
        "schedule_title" | "start_dt" | "end_dt" |
        "is_all_day" | "location" | "description"
    >,
    next: Pick<
        Schedule,
        "schedule_title" | "start_dt" | "end_dt" |
        "is_all_day" | "location" | "description"
    >,
    recurrenceChanged: boolean = false
): boolean {

    return (
        previous.schedule_title !== next.schedule_title ||
        new Date(previous.start_dt).getTime() !== new Date(next.start_dt).getTime() ||
        new Date(previous.end_dt).getTime() !== new Date(next.end_dt).getTime() ||
        previous.is_all_day !== next.is_all_day ||
        previous.location !== next.location ||
        previous.description !== next.description ||
        recurrenceChanged
    );
}

/** 일정 알림의 한국 시간 기준 날짜 및 시간 표시 */
const DATE_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
    timeZone: CALENDAR_SETTINGS.TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

const TIME_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
    timeZone: CALENDAR_SETTINGS.TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

/**
 * 일정 기간 표시값
 *
 * 종일 일정 종료 일시는 포함하지 않는 날짜로 저장하므로
 * 사용자에게 보여주는 마지막 날짜는 하루를 차감합니다.
 */
export function formatScheduleNotificationPeriod(
    schedule: ScheduleNotificationInfo
): string {
    const start = new Date(schedule.start_dt);
    const end = new Date(schedule.end_dt);

    if (schedule.is_all_day) {
        const last = new Date(end.getTime() - 1);
        const startDate = DATE_FORMATTER.format(start);
        const lastDate = DATE_FORMATTER.format(last);

        return startDate === lastDate
            ? `${startDate} (종일)`
            : `${startDate} ~ ${lastDate} (종일)`;
    }

    return (
        `${DATE_FORMATTER.format(start)} ${TIME_FORMATTER.format(start)} ~ ` +
        `${DATE_FORMATTER.format(end)} ${TIME_FORMATTER.format(end)}`
    );
}

/**
 * 일정 즉시 알림 문구 및 유형 결정
 *
 * 일정 제목은 본문에 포함하고 알림 제목은 고정 문구를 사용합니다.
 * 삭제·참석 제외 알림에는 업무 이동 경로를 지정하지 않습니다.
 * 반복 전체와 개별 회차를 본문에서 구분합니다.
 */
export function buildScheduleNotificationContent(
    action: ScheduleNotificationAction,
    schedule: ScheduleNotificationInfo,
    scope: "SINGLE" | "SERIES" | "OCCURRENCE"
) {
    const subject = scope === "SERIES"
        ? `[반복 일정 전체] ${schedule.schedule_title}`
        : scope === "OCCURRENCE"
            ? `[개별 회차] ${schedule.schedule_title}`
            : schedule.schedule_title;

    const period = formatScheduleNotificationPeriod(schedule);

    switch (action) {
        case "INVITATION":
            return {
                notificationType: NOTIFICATION_TYPES.SCHEDULE_INVITATION,
                title: "일정 참석 요청",
                message: `${subject} 일정의 참석자로 지정되었습니다.\n${period}`,
                targetPath: "/schedules",
            };

        case "UPDATED":
            return {
                notificationType: NOTIFICATION_TYPES.SCHEDULE_UPDATED,
                title: "일정 변경",
                message: `${subject} 일정이 변경되었습니다.\n${period}`,
                targetPath: "/schedules",
            };

        case "DELETED":
            return {
                notificationType: NOTIFICATION_TYPES.SCHEDULE_DELETED,
                title: scope === "OCCURRENCE" ? "일정 회차 취소" : "일정 삭제",
                message: `${subject} 일정이 취소되었습니다.\n${period}`,
                targetPath: null,
            };

        case "REMOVED":
            return {
                notificationType: NOTIFICATION_TYPES.SCHEDULE_DELETED,
                title: "일정 참석 취소",
                message: `${subject} 일정의 참석 대상에서 제외되었습니다.\n${period}`,
                targetPath: null,
            };
    }
}
