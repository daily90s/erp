import {
    SCHEDULE_TYPES,
    SCHEDULE_COLORS,
    type ScheduleType,
    type ScheduleColor,
    type ScheduleInput,
    type ScheduleQuery,
} from "@/features/schedules/types";

import {
    CALENDAR_SETTINGS,
    SCHEDULE_LIMITS,
} from "@/features/schedules/schedule-policy";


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