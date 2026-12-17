import {
    SCHEDULE_TYPES,
    SCHEDULE_COLORS,
    type CalendarView,
    type ScheduleType,
    type ScheduleColor,
    type ScheduleRecurrenceFrequency,
    type ScheduleRecurrenceWeekday,
    type ScheduleRecurrenceEndType,
} from "@/features/schedules/types";


/**
 * 일정 관리 메뉴 코드
 */
export const SCHEDULE_MENU_CODE = "SCHEDULE";


/**
 * 일정 관리 상세 권한 코드
 */
export const SCHEDULE_PERMISSION_CODES = {
    ACCESS: "SCHEDULE_ACCESS",
    COMPANY_MANAGE: "SCHEDULE_COMPANY_MANAGE",
} as const;


export type SchedulePermissionCode =
    (typeof SCHEDULE_PERMISSION_CODES)[
        keyof typeof SCHEDULE_PERMISSION_CODES
        ];


/**
 * 일정 구분별 관리 권한 반환
 */
export function getSchedulePermissionCode(
    scheduleType: ScheduleType,
): SchedulePermissionCode {

    return scheduleType === SCHEDULE_TYPES.COMPANY
        ? SCHEDULE_PERMISSION_CODES.COMPANY_MANAGE
        : SCHEDULE_PERMISSION_CODES.ACCESS;
}


/**
 * 캘린더 기본 조회 방식
 */
export const DEFAULT_CALENDAR_VIEW: CalendarView = "month";


/**
 * 캘린더 조회 방식별 화면 표시 명칭
 */
export const CALENDAR_VIEW_LABELS: Readonly<
    Record<CalendarView, string>
> = {
    day: "일간",
    week: "주간",
    month: "월간",
};


/**
 * 캘린더 조회 방식 표시 순서
 */
export const CALENDAR_VIEW_ORDER: readonly CalendarView[] = [
    "day",
    "week",
    "month",
];


/**
 * 캘린더 공통 설정
 *
 * firstDay:
 * 0 = 일요일
 * 1 = 월요일
 */
export const CALENDAR_SETTINGS = {
    LOCALE: "ko",
    TIME_ZONE: "Asia/Seoul",

    FIRST_DAY: 0,

    SLOT_MIN_TIME: "00:00:00",
    SLOT_MAX_TIME: "24:00:00",
    SLOT_DURATION: "00:30:00",
    SLOT_LABEL_INTERVAL: "01:00:00",

    SCROLL_TIME: "09:00:00",

    DEFAULT_EVENT_DURATION_MINUTES: 60,
} as const;


/**
 * 일정 입력값 제한
 */
export const SCHEDULE_LIMITS = {
    TITLE_MAX_LENGTH: 200,
    LOCATION_MAX_LENGTH: 200,
    DESCRIPTION_MAX_LENGTH: 5000,

    /**
     * 기간 조회 API의 최대 조회 범위
     */
    MAX_QUERY_RANGE_DAYS: 93,
} as const;


/**
 * 일정 기본 구분
 */
export const DEFAULT_SCHEDULE_TYPE: ScheduleType =
    SCHEDULE_TYPES.PERSONAL;


/**
 * 일정 구분별 기본 색상
 */
export const DEFAULT_SCHEDULE_COLORS: Readonly<
    Record<ScheduleType, ScheduleColor>
> = {
    PERSONAL: SCHEDULE_COLORS.BLUE,
    DEPARTMENT: SCHEDULE_COLORS.GREEN,
    COMPANY: SCHEDULE_COLORS.PURPLE,
};


/**
 * 일정 색상 화면 표시 정보
 */
export interface ScheduleColorStyle {
    label: string;
    backgroundColor: string;
    textColor: string;
    borderColor: string;
}


/**
 * 일정 색상별 화면 스타일
 */
export const SCHEDULE_COLOR_STYLES: Readonly<
    Record<ScheduleColor, Readonly<ScheduleColorStyle>>
> = {
    BLUE: {
        label: "파란색",
        backgroundColor: "#DBEAFE",
        textColor: "#1E40AF",
        borderColor: "#3B82F6",
    },

    GREEN: {
        label: "초록색",
        backgroundColor: "#DCFCE7",
        textColor: "#166534",
        borderColor: "#22C55E",
    },

    PURPLE: {
        label: "보라색",
        backgroundColor: "#F3E8FF",
        textColor: "#6B21A8",
        borderColor: "#A855F7",
    },

    ORANGE: {
        label: "주황색",
        backgroundColor: "#FFEDD5",
        textColor: "#9A3412",
        borderColor: "#F97316",
    },

    PINK: {
        label: "분홍색",
        backgroundColor: "#FCE7F3",
        textColor: "#9D174D",
        borderColor: "#EC4899",
    },

    GRAY: {
        label: "회색",
        backgroundColor: "#F1F5F9",
        textColor: "#334155",
        borderColor: "#94A3B8",
    },
};


/**
 * 일정 구분별 기본 색상 반환
 */
export function getDefaultScheduleColor(
    scheduleType: ScheduleType,
): ScheduleColor {
    return DEFAULT_SCHEDULE_COLORS[scheduleType];
}


/**
 * 일정 색상 스타일 반환
 */
export function getScheduleColorStyle(
    color: ScheduleColor,
): Readonly<ScheduleColorStyle> {
    return SCHEDULE_COLOR_STYLES[color];
}

/**
 * 반복 주기별 화면 표시 명칭
 */
export const SCHEDULE_RECURRENCE_FREQUENCY_LABELS: Readonly<
    Record<ScheduleRecurrenceFrequency, string>
> = {
    DAILY: "매일",
    WEEKLY: "매주",
    MONTHLY: "매월",
    YEARLY: "매년",
};


/**
 * 반복 요일별 화면 표시 명칭
 */
export const SCHEDULE_RECURRENCE_WEEKDAY_LABELS: Readonly<
    Record<ScheduleRecurrenceWeekday, string>
> = {
    MO: "월",
    TU: "화",
    WE: "수",
    TH: "목",
    FR: "금",
    SA: "토",
    SU: "일",
};


/**
 * 반복 종료 방식별 화면 표시 명칭
 */
export const SCHEDULE_RECURRENCE_END_LABELS: Readonly<
    Record<ScheduleRecurrenceEndType, string>
> = {
    NEVER: "종료 없음",
    UNTIL: "종료일 지정",
    COUNT: "반복 횟수 지정",
};