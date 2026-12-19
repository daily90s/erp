import {
    SCHEDULE_TYPES,
    SCHEDULE_TYPE_LABELS,
    type ScheduleType,
    type ScheduleColor,
    type ScheduleInput,
    type ScheduleSelection,
    type ScheduleDetailItem,
    type ScheduleRecurrence
} from "@/features/schedules/types";

import {
    CALENDAR_SETTINGS,
    SCHEDULE_LIMITS,
    DEFAULT_SCHEDULE_TYPE,
    getDefaultScheduleColor
} from "@/features/schedules/schedule-policy";

import {
    isValidScheduleDateTime,
    validateScheduleRecurrence
} from "@/features/schedules/validation";

import {
    getKoreanDateKey
} from "@/features/schedules/calendar-utils";

import {
    isScheduleReminderMinutes,
    type ScheduleReminderMinutes
} from "@/features/schedules/reminder-policy";

/**
 * 등록 가능한 일정 범위
 */
export interface ScheduleScopeOption {
    schedule_type: ScheduleType;
    department_id: number | null;
    label: string;
}

/**
 * 일정 상세 모달에서 사용하는 데이터
 */
export type ScheduleModalDetail = ScheduleInput & Pick<
    ScheduleDetailItem,
    | "schedule_id"
    | "employee_name"
    | "department_name"
    | "access"
    | "original_start_dt"
    | "is_exception"
    | "series"
    | "attendees"
    | "can_respond"
    | "my_response_status"
>;

/**
 * 일정 모달 초기 상태
 */
export type ScheduleModalState =
    | {
    mode: "CREATE";
    selection: ScheduleSelection;
}
    | {
    mode: "VIEW";
    schedule: ScheduleModalDetail;
};

/**
 * 일정 입력 폼 상태
 */
export interface ScheduleFormValues {
    scopeKey: string;
    title: string;
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
    isAllDay: boolean;
    location: string;
    description: string;
    colorCode: ScheduleColor;
    recurrence: ScheduleRecurrence | null;

    // 0은 일정 시작 시, null은 알림 안 함을 의미한다.
    reminderMinutes: ScheduleReminderMinutes | null;

    attendeeIds: number[];
}

const TIME_FORMATTER = new Intl.DateTimeFormat(
    "en-GB",
    {
        timeZone: CALENDAR_SETTINGS.TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }
);

/**
 * 일정 범위 고유 식별값 반환
 */
export function getScheduleScopeKey(
    scope: Pick<
        ScheduleScopeOption,
        "schedule_type" | "department_id"
    >
): string {
    return `${scope.schedule_type}:${scope.department_id ?? ""}`;
}

/**
 * 기존 일정 범위 정보 반환
 */
export function getScheduleDetailScope(
    schedule: ScheduleModalDetail
): ScheduleScopeOption {
    const typeLabel =
        SCHEDULE_TYPE_LABELS[schedule.schedule_type];

    return {
        schedule_type: schedule.schedule_type,
        department_id: schedule.department_id,

        label:
            schedule.schedule_type === SCHEDULE_TYPES.DEPARTMENT &&
            schedule.department_name
                ? `${typeLabel} · ${schedule.department_name}`
                : typeLabel
    };
}

/**
 * 날짜 문자열 기준 날짜 이동
 */
function shiftDateKey(
    dateKey: string,
    days: number
): string {
    const date = new Date(
        `${dateKey}T00:00:00Z`
    );

    date.setUTCDate(
        date.getUTCDate() + days
    );

    return date.toISOString().slice(0, 10);
}

/**
 * 일정 기간을 사용자 입력 폼 형식으로 변환
 */
function getFormPeriod(
    selection: ScheduleSelection
) {
    const start = new Date(selection.start_dt);
    const end = new Date(selection.end_dt);

    const startDate = getKoreanDateKey(start);
    const endDate = getKoreanDateKey(end);

    return {
        startDate,

        startTime: selection.is_all_day
            ? "09:00"
            : TIME_FORMATTER.format(start),

        endDate: selection.is_all_day
            ? shiftDateKey(endDate, -1)
            : endDate,

        endTime: selection.is_all_day
            ? "10:00"
            : TIME_FORMATTER.format(end),

        isAllDay: selection.is_all_day
    };
}

/**
 * 신규 일정 입력 폼 초기값
 */
export function createScheduleFormValues(
    selection: ScheduleSelection,
    scopes: readonly ScheduleScopeOption[]
): ScheduleFormValues {
    const scope =
        scopes.find(
            (item) =>
                item.schedule_type === DEFAULT_SCHEDULE_TYPE
        ) ?? scopes[0];

    return {
        ...getFormPeriod(selection),

        scopeKey: scope
            ? getScheduleScopeKey(scope)
            : "",

        title: "",
        location: "",
        description: "",

        colorCode: getDefaultScheduleColor(
            scope?.schedule_type ??
            DEFAULT_SCHEDULE_TYPE
        ),

        recurrence: null,
        reminderMinutes: null,
        attendeeIds: []
    };
}

/**
 * 기존 일정 조회 및 수정 초기값
 */
export function getScheduleFormValues(
    schedule: ScheduleModalDetail
): ScheduleFormValues {
    return {
        ...getFormPeriod({
            start_dt: schedule.start_dt,
            end_dt: schedule.end_dt,
            is_all_day: schedule.is_all_day
        }),

        scopeKey: getScheduleScopeKey(schedule),
        title: schedule.schedule_title,
        location: schedule.location ?? "",
        description: schedule.description ?? "",
        colorCode: schedule.color_code,

        recurrence: schedule.recurrence ?? null,
        // 0분 설정도 유지하기 위해 null 병합 연산자를 사용한다.
        reminderMinutes: schedule.reminder_minutes ?? null,
        attendeeIds: [...(schedule.attendee_ids ?? [])]
    };
}

/**
 * 일정 알림 설정을 API 요청 필드로 변환
 *
 * 신규 일정은 선택한 값을 전달하고, 기존 일정은 변경된 경우에만
 * 전달한다. null은 명시적인 알림 해제이며 미전달은 기존 설정 유지다.
 * 개별 반복 회차에서는 원본 일정의 공통 알림 설정을 변경하지 않는다.
 */
export function buildScheduleReminderInput(
    minutes: ScheduleReminderMinutes | null,
    original?: Pick<ScheduleInput, "reminder_minutes"> & {
        original_start_dt?: string;
    }
): Pick<ScheduleInput, "reminder_minutes"> {

    if (original?.original_start_dt !== undefined) {
        return {};
    }

    if (minutes !== null && !isScheduleReminderMinutes(minutes)) {
        throw new Error("올바른 일정 알림 시간을 선택해 주세요.");
    }

    if (original && minutes === (original.reminder_minutes ?? null)) {
        return {};
    }

    return {
        reminder_minutes: minutes,
    };
}

/**
 * 입력 폼 데이터를 API 요청 형식으로 변환
 *
 * 최종 서버 검증은 validation.ts에서 처리한다.
 */
export function buildScheduleInput(
    values: ScheduleFormValues,
    scopes: readonly ScheduleScopeOption[],
    original?: ScheduleModalDetail
): ScheduleInput {
    const scope = scopes.find(
        (item) =>
            getScheduleScopeKey(item) === values.scopeKey
    );

    if (!scope) {
        throw new Error(
            "등록 가능한 일정 구분을 선택해 주세요."
        );
    }

    const title = values.title.trim();
    const location = values.location.trim();
    const description = values.description.trim();

    if (!title) {
        throw new Error("일정 제목을 입력해 주세요.");
    }

    if (
        title.length > SCHEDULE_LIMITS.TITLE_MAX_LENGTH
    ) {
        throw new Error("일정 제목이 너무 깁니다.");
    }

    if (
        location.length >
        SCHEDULE_LIMITS.LOCATION_MAX_LENGTH
    ) {
        throw new Error("장소 입력 내용이 너무 깁니다.");
    }

    if (
        description.length >
        SCHEDULE_LIMITS.DESCRIPTION_MAX_LENGTH
    ) {
        throw new Error("상세 내용이 너무 깁니다.");
    }

    if (
        scope.schedule_type === SCHEDULE_TYPES.DEPARTMENT &&
        (
            scope.department_id === null ||
            !Number.isSafeInteger(scope.department_id) ||
            scope.department_id <= 0
        )
    ) {
        throw new Error("유효한 부서를 선택해 주세요.");
    }

    const startTime = values.isAllDay
        ? "00:00"
        : values.startTime;

    const endTime = values.isAllDay
        ? "00:00"
        : values.endTime;

    let startDateTime =
        `${values.startDate}T${startTime}:00+09:00`;

    let endDateTime =
        `${values.endDate}T${endTime}:00+09:00`;

    if (
        !isValidScheduleDateTime(startDateTime) ||
        !isValidScheduleDateTime(endDateTime)
    ) {
        throw new Error(
            "시작일과 종료일을 올바르게 입력해 주세요."
        );
    }

    if (values.isAllDay) {
        if (values.endDate < values.startDate) {
            throw new Error(
                "종료일은 시작일보다 이전일 수 없습니다."
            );
        }

        // 종일 일정 종료일은 포함하지 않는 날짜로 변환
        endDateTime =
            `${shiftDateKey(values.endDate, 1)}T00:00:00+09:00`;
    }

    // 기존 일정의 시간이 변경되지 않았다면
    // 기존 초 단위 값도 유지한다.
    if (
        original &&
        !original.is_all_day &&
        !values.isAllDay
    ) {
        const initial =
            getScheduleFormValues(original);

        if (
            values.startDate === initial.startDate &&
            values.startTime === initial.startTime
        ) {
            startDateTime = original.start_dt;
        }

        if (
            values.endDate === initial.endDate &&
            values.endTime === initial.endTime
        ) {
            endDateTime = original.end_dt;
        }
    }

    if (
        !isValidScheduleDateTime(startDateTime) ||
        !isValidScheduleDateTime(endDateTime)
    ) {
        throw new Error("유효하지 않은 일정 시간입니다.");
    }

    const start = new Date(startDateTime);
    const end = new Date(endDateTime);

    if (end.getTime() <= start.getTime()) {
        throw new Error(
            "종료 시간은 시작 시간보다 이후여야 합니다."
        );
    }

    /**
     * 반복 일정 설정 검증
     */
    const recurrenceResult = validateScheduleRecurrence(
        values.recurrence,
        start
    );

    if (!recurrenceResult.success) {
        throw new Error(recurrenceResult.message);
    }

    return {
        schedule_type: scope.schedule_type,

        department_id:
            scope.schedule_type === SCHEDULE_TYPES.DEPARTMENT
                ? scope.department_id
                : null,

        schedule_title: title,

        start_dt: start.toISOString(),
        end_dt: end.toISOString(),

        is_all_day: values.isAllDay,

        location: location || null,
        description: description || null,

        color_code: values.colorCode,

        recurrence: recurrenceResult.data ?? null,

        ...buildScheduleReminderInput(
            values.reminderMinutes,
            original
        ),

        attendee_ids: scope.schedule_type === SCHEDULE_TYPES.PERSONAL
            ? []
            : [...values.attendeeIds]
    };
}
