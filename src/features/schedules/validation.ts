import {
    SCHEDULE_TYPES,
    SCHEDULE_COLORS,
    type ScheduleType,
    type ScheduleColor,
    type ScheduleInput,
    type ScheduleQuery,
    SCHEDULE_RECURRENCE_FREQUENCIES,
    SCHEDULE_RECURRENCE_WEEKDAYS,
    SCHEDULE_RECURRENCE_END_TYPES,
    type ScheduleRecurrence,
    type ScheduleRecurrenceWeekday,
} from "@/features/schedules/types";

import {
    CALENDAR_SETTINGS,
    SCHEDULE_LIMITS,
} from "@/features/schedules/schedule-policy";

import {
    isScheduleReminderMinutes,
} from "@/features/schedules/reminder-policy";


/**
 * 일정 입력값 검증 결과
 */
export type ScheduleValidationResult<T> =
    | {
    success: true;
    data: T;
}
    | {
    success: false;
    message: string;
};

import { getKoreanDateKey } from "@/features/schedules/calendar-utils";

/**
 * 일정 입력값 검증 메시지
 */
export const SCHEDULE_VALIDATION_MESSAGES = {
    INVALID_INPUT:
        "올바르지 않은 일정 요청입니다.",

    INVALID_ID:
        "올바르지 않은 ID입니다.",

    INVALID_TYPE:
        "올바르지 않은 일정 구분입니다.",

    INVALID_TITLE:
        "일정 제목을 입력해 주세요.",

    TITLE_TOO_LONG:
        `일정 제목은 ${SCHEDULE_LIMITS.TITLE_MAX_LENGTH}자 이하로 입력해 주세요.`,

    INVALID_START:
        "올바른 시작 일시를 입력해 주세요.",

    INVALID_END:
        "올바른 종료 일시를 입력해 주세요.",

    INVALID_DATE_RANGE:
        "종료 일시는 시작 일시보다 이후여야 합니다.",

    INVALID_ALL_DAY:
        "종일 일정 여부가 올바르지 않습니다.",

    INVALID_ALL_DAY_RANGE:
        "종일 일정은 날짜 단위로 설정해 주세요.",

    INVALID_DEPARTMENT:
        "대상 부서를 선택해 주세요.",

    DEPARTMENT_NOT_ALLOWED:
        "개인 일정 및 전사 일정에는 대상 부서를 지정할 수 없습니다.",

    INVALID_LOCATION:
        "장소 정보가 올바르지 않습니다.",

    LOCATION_TOO_LONG:
        `장소는 ${SCHEDULE_LIMITS.LOCATION_MAX_LENGTH}자 이하로 입력해 주세요.`,

    INVALID_DESCRIPTION:
        "상세 내용이 올바르지 않습니다.",

    DESCRIPTION_TOO_LONG:
        `상세 내용은 ${SCHEDULE_LIMITS.DESCRIPTION_MAX_LENGTH}자 이하로 입력해 주세요.`,

    INVALID_COLOR:
        "올바르지 않은 일정 색상입니다.",

    INVALID_QUERY_TYPES:
        "일정 구분 조회 조건이 올바르지 않습니다.",

    QUERY_RANGE_TOO_LONG:
        `일정 조회 기간은 최대 ${SCHEDULE_LIMITS.MAX_QUERY_RANGE_DAYS}일까지 가능합니다.`,

    INVALID_REMINDER:
        "올바른 일정 알림 시간을 선택해 주세요.",

    INVALID_RECURRENCE:
        "올바르지 않은 반복 일정 설정입니다.",

    INVALID_RECURRENCE_FREQUENCY:
        "올바른 반복 주기를 선택해 주세요.",

    INVALID_RECURRENCE_INTERVAL:
        "올바르지 않은 반복 간격입니다.",

    INVALID_RECURRENCE_WEEKDAYS:
        "올바른 반복 요일을 선택해 주세요.",

    RECURRENCE_START_WEEKDAY_REQUIRED:
        "반복 요일에 일정 시작일의 요일을 포함해 주세요.",

    INVALID_RECURRENCE_END_TYPE:
        "올바른 반복 종료 방식을 선택해 주세요.",

    INVALID_RECURRENCE_UNTIL:
        "반복 종료일은 일정 시작일보다 이전일 수 없습니다.",

    INVALID_RECURRENCE_COUNT:
        "올바른 반복 횟수를 입력해 주세요.",
} as const;


/**
 * MySQL signed INT 최대값
 */
const MAX_INT_VALUE = 2_147_483_647;


/**
 * 하루의 밀리초
 */
const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;


/**
 * 시간대가 포함된 ISO 8601 날짜 및 시간 형식
 *
 * 허용 예시:
 * 2026-12-16T09:00:00+09:00
 * 2026-12-16T00:00:00Z
 * 2026-12-16T00:00:00.000Z
 */
const ISO_DATE_TIME_PATTERN =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;


/**
 * 한국 시간 기준 자정 여부 확인용 Formatter
 */
const SCHEDULE_TIME_FORMATTER = new Intl.DateTimeFormat(
    "en-GB",
    {
        timeZone: CALENDAR_SETTINGS.TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    },
);


/**
 * 일반 객체 여부 확인
 */
function isRecord(
    value: unknown,
): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
    );
}


/**
 * 검증 실패 결과 생성
 */
function validationFailure(
    message: string,
): ScheduleValidationResult<never> {
    return {
        success: false,
        message,
    };
}


/**
 * MySQL INT 범위의 양의 정수 여부 확인
 */
export function isValidScheduleId(
    value: unknown,
): value is number {
    return (
        typeof value === "number" &&
        Number.isInteger(value) &&
        value > 0 &&
        value <= MAX_INT_VALUE
    );
}


/**
 * 일정 구분 검증
 */
export function isValidScheduleType(
    value: unknown,
): value is ScheduleType {
    return (
        typeof value === "string" &&
        Object.values(SCHEDULE_TYPES).some(
            (scheduleType) => scheduleType === value,
        )
    );
}


/**
 * 일정 색상 검증
 */
export function isValidScheduleColor(
    value: unknown,
): value is ScheduleColor {
    return (
        typeof value === "string" &&
        Object.values(SCHEDULE_COLORS).some(
            (color) => color === value,
        )
    );
}


/**
 * 윤년 여부 확인
 */
function isLeapYear(year: number): boolean {
    return (
        year % 4 === 0 &&
        (year % 100 !== 0 || year % 400 === 0)
    );
}


/**
 * 해당 월의 마지막 날짜 반환
 */
function getDaysInMonth(
    year: number,
    month: number,
): number {
    const days = [
        31,
        isLeapYear(year) ? 29 : 28,
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];

    return days[month - 1] ?? 0;
}


/**
 * 날짜 및 시간 문자열 검증
 *
 * JavaScript Date의 자동 날짜 보정을 방지하기 위해
 * 연도, 월, 일, 시, 분, 초를 개별적으로 확인한다.
 *
 * DB의 DATETIME(0) 정밀도에 맞춰
 * 밀리초가 0이 아닌 입력값은 허용하지 않는다.
 */
export function isValidScheduleDateTime(
    value: unknown,
): value is string {
    if (typeof value !== "string") {
        return false;
    }

    const matched = ISO_DATE_TIME_PATTERN.exec(value);

    if (!matched) {
        return false;
    }

    const year = Number(matched[1]);
    const month = Number(matched[2]);
    const day = Number(matched[3]);

    const hour = Number(matched[4]);
    const minute = Number(matched[5]);
    const second = Number(matched[6]);

    const fraction = matched[7];
    const timeZone = matched[8];

    if (year < 1000 || year > 9999) {
        return false;
    }

    if (month < 1 || month > 12) {
        return false;
    }

    if (
        day < 1 ||
        day > getDaysInMonth(year, month)
    ) {
        return false;
    }

    if (
        hour < 0 ||
        hour > 23 ||
        minute < 0 ||
        minute > 59 ||
        second < 0 ||
        second > 59
    ) {
        return false;
    }

    if (
        fraction !== undefined &&
        Number(fraction) !== 0
    ) {
        return false;
    }

    if (timeZone !== "Z") {
        const offsetHour = Number(
            timeZone.slice(1, 3),
        );

        const offsetMinute = Number(
            timeZone.slice(4, 6),
        );

        if (
            offsetHour > 14 ||
            offsetMinute > 59 ||
            (
                offsetHour === 14 &&
                offsetMinute !== 0
            )
        ) {
            return false;
        }
    }

    const parsedDate = new Date(value);

    if (!Number.isFinite(parsedDate.getTime())) {
        return false;
    }

    /**
     * 시간대 변환 후에도 MySQL DATETIME의
     * 연도 범위를 벗어나지 않아야 한다.
     */
    const utcYear = parsedDate.getUTCFullYear();

    return utcYear >= 1000 && utcYear <= 9999;
}


/**
 * 한국 시간 기준 자정 여부 확인
 */
export function isScheduleMidnight(
    value: string,
): boolean {
    if (!isValidScheduleDateTime(value)) {
        return false;
    }

    const date = new Date(value);

    const parts =
        SCHEDULE_TIME_FORMATTER.formatToParts(date);

    const hour = parts.find(
        (part) => part.type === "hour",
    )?.value;

    const minute = parts.find(
        (part) => part.type === "minute",
    )?.value;

    const second = parts.find(
        (part) => part.type === "second",
    )?.value;

    return (
        hour === "00" &&
        minute === "00" &&
        second === "00"
    );
}


/**
 * 선택 입력 문자열 검증
 */
function validateOptionalText(
    value: unknown,
    maxLength: number,
    invalidMessage: string,
    tooLongMessage: string,
): ScheduleValidationResult<string | null> {
    if (value === null || value === undefined) {
        return {
            success: true,
            data: null,
        };
    }

    if (typeof value !== "string") {
        return validationFailure(invalidMessage);
    }

    const normalized = value.trim();

    if (normalized.length > maxLength) {
        return validationFailure(tooLongMessage);
    }

    return {
        success: true,
        data: normalized.length > 0
            ? normalized
            : null,
    };
}

/**
 * 반복 일정 설정 검증
 */
export function validateScheduleRecurrence(
    input: unknown,
    startDate: Date,
): ScheduleValidationResult<
    ScheduleRecurrence | null | undefined
> {
    // 반복 설정 미전달
    if (input === undefined) {
        return {
            success: true,
            data: undefined,
        };
    }

    // 반복 안 함
    if (input === null) {
        return {
            success: true,
            data: null,
        };
    }

    if (!isRecord(input)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE,
        );
    }

    const {
        frequency,
        repeat_interval,
        repeat_weekdays,
        end_type,
        repeat_until,
        repeat_count,
    } = input;

    /**
     * 반복 주기 검증
     */
    const normalizedFrequency = Object.values(
        SCHEDULE_RECURRENCE_FREQUENCIES,
    ).find((value) => value === frequency);

    if (!normalizedFrequency) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE_FREQUENCY,
        );
    }

    /**
     * 반복 간격 검증
     *
     * 주간 반복: 매주 또는 격주
     * 그 외 반복: 간격 1
     */
    if (
        repeat_interval !== 1 &&
        !(
            normalizedFrequency ===
            SCHEDULE_RECURRENCE_FREQUENCIES.WEEKLY &&
            repeat_interval === 2
        )
    ) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE_INTERVAL,
        );
    }

    const startDateKey = getKoreanDateKey(startDate);

    /**
     * 반복 요일 검증
     */
    let normalizedWeekdays:
        ScheduleRecurrenceWeekday[] | null = null;

    if (
        normalizedFrequency ===
        SCHEDULE_RECURRENCE_FREQUENCIES.WEEKLY
    ) {
        if (
            !Array.isArray(repeat_weekdays) ||
            repeat_weekdays.length === 0
        ) {
            return validationFailure(
                SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE_WEEKDAYS,
            );
        }

        normalizedWeekdays = Object.values(
            SCHEDULE_RECURRENCE_WEEKDAYS,
        ).filter((weekday) =>
            repeat_weekdays.includes(weekday),
        );

        if (
            normalizedWeekdays.length !==
            repeat_weekdays.length
        ) {
            return validationFailure(
                SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE_WEEKDAYS,
            );
        }

        /**
         * 시작일의 요일이 반복 요일에 포함되는지 확인
         */
        const weekdays: ScheduleRecurrenceWeekday[] = [
            SCHEDULE_RECURRENCE_WEEKDAYS.SUNDAY,
            SCHEDULE_RECURRENCE_WEEKDAYS.MONDAY,
            SCHEDULE_RECURRENCE_WEEKDAYS.TUESDAY,
            SCHEDULE_RECURRENCE_WEEKDAYS.WEDNESDAY,
            SCHEDULE_RECURRENCE_WEEKDAYS.THURSDAY,
            SCHEDULE_RECURRENCE_WEEKDAYS.FRIDAY,
            SCHEDULE_RECURRENCE_WEEKDAYS.SATURDAY,
        ];

        const startWeekday = weekdays[
            new Date(
                `${startDateKey}T00:00:00Z`,
            ).getUTCDay()
            ];

        if (!normalizedWeekdays.includes(startWeekday)) {
            return validationFailure(
                SCHEDULE_VALIDATION_MESSAGES
                    .RECURRENCE_START_WEEKDAY_REQUIRED,
            );
        }
    } else if (
        repeat_weekdays !== null &&
        repeat_weekdays !== undefined
    ) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE_WEEKDAYS,
        );
    }

    /**
     * 반복 종료 방식 검증
     */
    const normalizedEndType = Object.values(
        SCHEDULE_RECURRENCE_END_TYPES,
    ).find((value) => value === end_type);

    if (!normalizedEndType) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE_END_TYPE,
        );
    }

    let normalizedUntil: string | null = null;
    let normalizedCount: number | null = null;

    /**
     * 반복 종료일 검증
     */
    if (
        normalizedEndType ===
        SCHEDULE_RECURRENCE_END_TYPES.UNTIL
    ) {
        if (
            typeof repeat_until !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(repeat_until) ||
            !isValidScheduleDateTime(
                `${repeat_until}T00:00:00+09:00`,
            ) ||
            repeat_until < startDateKey
        ) {
            return validationFailure(
                SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE_UNTIL,
            );
        }

        normalizedUntil = repeat_until;
    } else if (
        repeat_until !== null &&
        repeat_until !== undefined
    ) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE,
        );
    }

    /**
     * 반복 횟수 검증
     */
    if (
        normalizedEndType ===
        SCHEDULE_RECURRENCE_END_TYPES.COUNT
    ) {
        if (!isValidScheduleId(repeat_count)) {
            return validationFailure(
                SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE_COUNT,
            );
        }

        normalizedCount = repeat_count;
    } else if (
        repeat_count !== null &&
        repeat_count !== undefined
    ) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_RECURRENCE,
        );
    }

    /**
     * 검증 및 정규화 완료
     */
    return {
        success: true,
        data: {
            frequency: normalizedFrequency,
            repeat_interval,
            repeat_weekdays: normalizedWeekdays,

            end_type: normalizedEndType,
            repeat_until: normalizedUntil,
            repeat_count: normalizedCount,
        },
    };
}

/**
 * 일정 등록 및 수정 요청 검증
 *
 * 검증된 필드만 새로운 객체로 반환하여
 * 클라이언트가 전달한 임의의 필드가
 * DB 저장 데이터에 포함되지 않도록 한다.
 */
export function validateScheduleInput(
    input: unknown,
): ScheduleValidationResult<ScheduleInput> {
    if (!isRecord(input)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_INPUT,
        );
    }

    const {
        schedule_type,
        schedule_title,
        department_id,
        start_dt,
        end_dt,
        is_all_day,
        location,
        description,
        color_code,
        recurrence,
        attendee_ids,
        reminder_minutes,
    } = input;


    /**
     * 일정 구분 검증
     */
    if (!isValidScheduleType(schedule_type)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_TYPE,
        );
    }


    /**
     * 일정 제목 검증
     */
    if (
        typeof schedule_title !== "string" ||
        schedule_title.trim().length === 0
    ) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_TITLE,
        );
    }

    const normalizedTitle = schedule_title.trim();

    if (
        normalizedTitle.length >
        SCHEDULE_LIMITS.TITLE_MAX_LENGTH
    ) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.TITLE_TOO_LONG,
        );
    }


    /**
     * 시작 및 종료 일시 검증
     */
    if (!isValidScheduleDateTime(start_dt)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_START,
        );
    }

    if (!isValidScheduleDateTime(end_dt)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_END,
        );
    }

    const startDate = new Date(start_dt);
    const endDate = new Date(end_dt);

    if (endDate.getTime() <= startDate.getTime()) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_DATE_RANGE,
        );
    }


    /**
     * 종일 일정 여부 검증
     */
    if (typeof is_all_day !== "boolean") {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_ALL_DAY,
        );
    }

    if (
        is_all_day &&
        (
            !isScheduleMidnight(start_dt) ||
            !isScheduleMidnight(end_dt)
        )
    ) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_ALL_DAY_RANGE,
        );
    }


    /**
     * 대상 부서 검증
     */
    let normalizedDepartmentId: number | null = null;

    if (schedule_type === SCHEDULE_TYPES.DEPARTMENT) {
        if (!isValidScheduleId(department_id)) {
            return validationFailure(
                SCHEDULE_VALIDATION_MESSAGES.INVALID_DEPARTMENT,
            );
        }

        normalizedDepartmentId = department_id;
    } else {
        if (
            department_id !== null &&
            department_id !== undefined
        ) {
            return validationFailure(
                SCHEDULE_VALIDATION_MESSAGES.DEPARTMENT_NOT_ALLOWED,
            );
        }
    }


    /**
     * 장소 검증
     */
    const locationResult = validateOptionalText(
        location,
        SCHEDULE_LIMITS.LOCATION_MAX_LENGTH,
        SCHEDULE_VALIDATION_MESSAGES.INVALID_LOCATION,
        SCHEDULE_VALIDATION_MESSAGES.LOCATION_TOO_LONG,
    );

    if (!locationResult.success) {
        return locationResult;
    }


    /**
     * 상세 내용 검증
     */
    const descriptionResult = validateOptionalText(
        description,
        SCHEDULE_LIMITS.DESCRIPTION_MAX_LENGTH,
        SCHEDULE_VALIDATION_MESSAGES.INVALID_DESCRIPTION,
        SCHEDULE_VALIDATION_MESSAGES.DESCRIPTION_TOO_LONG,
    );

    if (!descriptionResult.success) {
        return descriptionResult;
    }


    /**
     * 일정 색상 검증
     */
    if (!isValidScheduleColor(color_code)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_COLOR,
        );
    }

    /**
     * 반복 일정 검증
     */
    // 참석자 미전달은 기존 설정 유지, 빈 배열은 명시적 해제
    let normalizedAttendeeIds: number[] | undefined;
    if (attendee_ids !== undefined) {
        if (
            !Array.isArray(attendee_ids) ||
            attendee_ids.length > 100 ||
            !attendee_ids.every(isValidScheduleId) ||
            new Set(attendee_ids).size !== attendee_ids.length ||
            (schedule_type === SCHEDULE_TYPES.PERSONAL && attendee_ids.length > 0)
        ) {
            return validationFailure("참석자는 중복 없이 최대 100명까지 선택할 수 있습니다. 개인 일정에는 참석자를 지정할 수 없습니다.");
        }
        normalizedAttendeeIds = attendee_ids;
    }

    /**
     * 알림 설정 검증
     *
     * 미전달은 기존 설정 유지, NULL은 알림 해제,
     * 숫자 0은 일정 시작 시점에 알림을 발송하는 설정입니다.
     */
    if (
        reminder_minutes !== undefined &&
        reminder_minutes !== null &&
        !isScheduleReminderMinutes(reminder_minutes)
    ) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_REMINDER
        );
    }

    const recurrenceResult = validateScheduleRecurrence(
        recurrence,
        startDate,
    );

    if (!recurrenceResult.success) {
        return recurrenceResult;
    }

    /**
     * 검증 및 정규화 완료
     */
    return {
        success: true,
        data: {
            schedule_type,
            schedule_title: normalizedTitle,

            department_id: normalizedDepartmentId,

            start_dt: startDate.toISOString(),
            end_dt: endDate.toISOString(),
            is_all_day,

            location: locationResult.data,
            description: descriptionResult.data,
            color_code,
            ...(recurrenceResult.data !== undefined
                ? { recurrence: recurrenceResult.data }
                : {}),
            ...(normalizedAttendeeIds !== undefined
                ? { attendee_ids: normalizedAttendeeIds }
                : {}),
            ...(reminder_minutes !== undefined
                ? { reminder_minutes }
                : {}),
        },
    };
}


/**
 * 일정 기간 조회 조건 검증
 */
export function validateScheduleQuery(
    input: unknown,
): ScheduleValidationResult<ScheduleQuery> {
    if (!isRecord(input)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_INPUT,
        );
    }

    const {
        start_dt,
        end_dt,
        schedule_types,
    } = input;


    /**
     * 조회 시작 및 종료 일시 검증
     */
    if (!isValidScheduleDateTime(start_dt)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_START,
        );
    }

    if (!isValidScheduleDateTime(end_dt)) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_END,
        );
    }

    const startDate = new Date(start_dt);
    const endDate = new Date(end_dt);

    const range =
        endDate.getTime() - startDate.getTime();

    if (range <= 0) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.INVALID_DATE_RANGE,
        );
    }


    /**
     * 최대 조회 기간 검증
     */
    const maxRange =
        SCHEDULE_LIMITS.MAX_QUERY_RANGE_DAYS *
        DAY_IN_MILLISECONDS;

    if (range > maxRange) {
        return validationFailure(
            SCHEDULE_VALIDATION_MESSAGES.QUERY_RANGE_TOO_LONG,
        );
    }


    /**
     * 일정 구분 조회 조건 검증
     */
    let normalizedTypes: ScheduleType[] | undefined;

    if (schedule_types !== undefined) {
        if (
            !Array.isArray(schedule_types) ||
            !schedule_types.every(isValidScheduleType)
        ) {
            return validationFailure(
                SCHEDULE_VALIDATION_MESSAGES.INVALID_QUERY_TYPES,
            );
        }

        normalizedTypes = [
            ...new Set<ScheduleType>(schedule_types),
        ];
    }


    /**
     * 검증 및 정규화 완료
     */
    return {
        success: true,
        data: {
            start_dt: startDate.toISOString(),
            end_dt: endDate.toISOString(),

            ...(normalizedTypes !== undefined
                ? {
                    schedule_types: normalizedTypes,
                }
                : {}),
        },
    };
}
