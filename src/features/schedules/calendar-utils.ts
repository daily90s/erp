import type { EventInput } from "@fullcalendar/react";

import type {
    ScheduleListItem,
    ScheduleSelection
} from "@/features/schedules/types";

import {
    CALENDAR_SETTINGS,
    getScheduleColorStyle
} from "@/features/schedules/schedule-policy";

/**
 * 캘린더 화면에 필요한 일정 데이터
 *
 * 상세 정보 및 감사 컬럼은 캘린더 렌더링에 필요하지 않다.
 */
export type ScheduleCalendarItem = Pick<
    ScheduleListItem,
    | "schedule_id"
    | "schedule_title"
    | "start_dt"
    | "end_dt"
    | "is_all_day"
    | "color_code"
    | "original_start_dt"
>;

const KOREAN_DATE_FORMATTER = new Intl.DateTimeFormat(
    "en-CA",
    {
        timeZone: CALENDAR_SETTINGS.TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }
);

/**
 * Date 객체를 한국 표준시 기준 YYYY-MM-DD로 변환
 */
export function getKoreanDateKey(date: Date): string {
    const parts =
        KOREAN_DATE_FORMATTER.formatToParts(date);

    const year = parts.find(
        (part) => part.type === "year"
    )?.value;

    const month = parts.find(
        (part) => part.type === "month"
    )?.value;

    const day = parts.find(
        (part) => part.type === "day"
    )?.value;

    if (!year || !month || !day) {
        throw new Error("INVALID_SCHEDULE_DATE");
    }

    return `${year}-${month}-${day}`;
}

/**
 * ERP 일정 데이터를 FullCalendar 이벤트로 변환
 */
export function toCalendarEvent(
    schedule: ScheduleCalendarItem
): EventInput {
    const colorStyle = getScheduleColorStyle(
        schedule.color_code
    );

    return {
        id: schedule.original_start_dt
            ? `${schedule.schedule_id}|${schedule.original_start_dt}`
            : String(schedule.schedule_id),
        title: schedule.schedule_title,

        start: schedule.is_all_day
            ? getKoreanDateKey(new Date(schedule.start_dt))
            : schedule.start_dt,

        end: schedule.is_all_day
            ? getKoreanDateKey(new Date(schedule.end_dt))
            : schedule.end_dt,

        allDay: schedule.is_all_day,

        color: colorStyle.backgroundColor,
        contrastColor: colorStyle.textColor,

        className: "schedule-calendar-event",

        editable: false,
        interactive: true
    };
}

/**
 * 캘린더 선택 영역을 일정 등록 초기값으로 변환
 *
 * - 일반 일정: 기본 60분
 * - 종일 일정: 기본 1일
 * - 범위 선택: 선택한 종료 시간 사용
 */
export function createScheduleSelection(
    start: Date,
    isAllDay: boolean,
    end?: Date
): ScheduleSelection {
    const durationMinutes = isAllDay
        ? 24 * 60
        : CALENDAR_SETTINGS.DEFAULT_EVENT_DURATION_MINUTES;

    const endDate = end ?? new Date(
        start.getTime() + durationMinutes * 60 * 1000
    );

    return {
        start_dt: start.toISOString(),
        end_dt: endDate.toISOString(),
        is_all_day: isAllDay
    };
}

/**
 * 상단 일정 등록 버튼의 기본 일정 생성
 *
 * 현재 캘린더 기준 날짜의 오전 9시부터 1시간
 */
export function createDefaultScheduleSelection(
    date: Date
): ScheduleSelection {
    const dateKey = getKoreanDateKey(date);

    const start = new Date(
        `${dateKey}T09:00:00+09:00`
    );

    return createScheduleSelection(start, false);
}
