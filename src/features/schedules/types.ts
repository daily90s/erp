/**
 * 일정 구분
 */
export const SCHEDULE_TYPES = {
    PERSONAL: "PERSONAL",
    DEPARTMENT: "DEPARTMENT",
    COMPANY: "COMPANY",
} as const;

export type ScheduleType =
    (typeof SCHEDULE_TYPES)[keyof typeof SCHEDULE_TYPES];


/**
 * 일정 구분별 화면 표시 명칭
 */
export const SCHEDULE_TYPE_LABELS: Record<ScheduleType, string> = {
    PERSONAL: "개인 일정",
    DEPARTMENT: "부서 일정",
    COMPANY: "전사 일정",
};


/**
 * 캘린더 조회 방식
 */
export type CalendarView = "day" | "week" | "month";


/**
 * 일정 모달 표시 방식
 */
export type ScheduleModalMode = "CREATE" | "VIEW" | "EDIT";


/**
 * 일정 색상
 */
export const SCHEDULE_COLORS = {
    BLUE: "BLUE",
    GREEN: "GREEN",
    PURPLE: "PURPLE",
    ORANGE: "ORANGE",
    PINK: "PINK",
    GRAY: "GRAY",
} as const;

export type ScheduleColor =
    (typeof SCHEDULE_COLORS)[keyof typeof SCHEDULE_COLORS];


/**
 * 일정 기본 정보
 */
export interface Schedule {
    schedule_id: number;
    employee_id: number;
    department_id: number | null;

    schedule_type: ScheduleType;
    schedule_title: string;

    start_dt: string;
    end_dt: string;
    is_all_day: boolean;

    location: string | null;
    description: string | null;
    color_code: ScheduleColor;

    create_user: number | null;
    create_dt: string;
    update_user: number | null;
    update_dt: string | null;
}


/**
 * 일정 상세 조회 정보
 */
export interface ScheduleDetail extends Schedule {
    employee_name: string;
    department_name: string | null;

    create_user_name: string | null;
    update_user_name: string | null;
}


/**
 * 일정 등록 및 수정 요청
 */
export interface ScheduleInput {
    schedule_type: ScheduleType;
    schedule_title: string;

    department_id: number | null;

    start_dt: string;
    end_dt: string;
    is_all_day: boolean;

    location: string | null;
    description: string | null;
    color_code: ScheduleColor;
}


/**
 * 일정 조회 조건
 *
 * 종료 일시는 조회 범위에 포함하지 않는다.
 */
export interface ScheduleQuery {
    start_dt: string;
    end_dt: string;
    schedule_types?: ScheduleType[];
}


/**
 * 일정 등록 모달 초기 날짜 및 시간
 */
export interface ScheduleSelection {
    start_dt: string;
    end_dt: string;
    is_all_day: boolean;
}


/**
 * 일정별 관리 가능 여부
 */
export interface ScheduleAccess {
    can_update: boolean;
    can_delete: boolean;
}


/**
 * 일정 목록 조회 응답 데이터
 */
export interface ScheduleListItem extends Schedule {
    employee_name: string;
    department_name: string | null;

    access: ScheduleAccess;
}


/**
 * 일정 상세 조회 응답 데이터
 */
export interface ScheduleDetailItem extends ScheduleDetail {
    access: ScheduleAccess;
}