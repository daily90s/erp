import {
    SCHEDULE_RECURRENCE_EXCEPTION_TYPES,
    type Schedule,
    type ScheduleQuery,
    type ScheduleRecurrence,
    type ScheduleRecurrenceException,
} from "@/features/schedules/types";

import {
    getScheduleOccurrences,
    type ScheduleOccurrence,
} from "@/features/schedules/recurrence-utils";


/**
 * 반복 일정 회차의 기본 표시 정보
 */
type ScheduleOccurrenceFields = Pick<
    Schedule,
    | "schedule_title"
    | "is_all_day"
    | "location"
    | "description"
    | "color_code"
>;


/**
 * 예외 처리된 반복 일정 회차
 */
export type ScheduleOccurrenceItem =
    ScheduleOccurrence &
    ScheduleOccurrenceFields & {
    is_exception: boolean;
};


/**
 * 반복 일정 개별 회차 예외 적용
 *
 * - 삭제된 회차 제외
 * - 수정된 회차 정보 적용
 * - 이동된 회차의 조회 범위 재확인
 */
export function getScheduleOccurrencesWithExceptions(
    schedule: ScheduleOccurrenceFields & Pick<
        Schedule,
        "start_dt" | "end_dt"
    >,
    recurrence: ScheduleRecurrence,
    exceptions: readonly ScheduleRecurrenceException[],
    query: Pick<
        ScheduleQuery,
        "start_dt" | "end_dt"
    >,
): ScheduleOccurrenceItem[] {
    const occurrences = getScheduleOccurrences(
        schedule,
        recurrence,
        query,
    );

    const exceptionMap = new Map(
        exceptions.map((exception) => [
            new Date(
                exception.original_start_dt,
            ).toISOString(),
            exception,
        ]),
    );

    const result: ScheduleOccurrenceItem[] = [];

    /**
     * 예외 정보가 없는 기본 반복 회차
     */
    for (const occurrence of occurrences) {
        if (
            exceptionMap.has(
                occurrence.original_start_dt,
            )
        ) {
            continue;
        }

        result.push({
            ...occurrence,

            schedule_title: schedule.schedule_title,
            is_all_day: schedule.is_all_day,
            location: schedule.location,
            description: schedule.description,
            color_code: schedule.color_code,

            is_exception: false,
        });
    }

    const queryStartTime = new Date(
        query.start_dt,
    ).getTime();

    const queryEndTime = new Date(
        query.end_dt,
    ).getTime();

    /**
     * 수정된 회차 반영
     *
     * 기존 조회 범위 밖의 회차가 수정되어
     * 현재 조회 범위로 이동한 경우도 포함한다.
     */
    for (const [
        originalStartDt,
        exception,
    ] of exceptionMap) {
        if (
            exception.exception_type ===
            SCHEDULE_RECURRENCE_EXCEPTION_TYPES.CANCELLED
        ) {
            continue;
        }

        const startDate = new Date(
            exception.override_start_dt,
        );

        const endDate = new Date(
            exception.override_end_dt,
        );

        if (
            !Number.isFinite(startDate.getTime()) ||
            !Number.isFinite(endDate.getTime()) ||
            endDate.getTime() <= startDate.getTime()
        ) {
            throw new Error(
                "반복 일정 예외 날짜 정보가 올바르지 않습니다.",
            );
        }

        if (
            startDate.getTime() >= queryEndTime ||
            endDate.getTime() <= queryStartTime
        ) {
            continue;
        }

        result.push({
            original_start_dt: originalStartDt,

            start_dt: startDate.toISOString(),
            end_dt: endDate.toISOString(),

            schedule_title: exception.override_title,
            is_all_day: exception.override_is_all_day,
            location: exception.override_location,
            description: exception.override_description,
            color_code: exception.override_color_code,

            is_exception: true,
        });
    }

    /**
     * 일정 시작 시간 기준 정렬
     */
    return result.sort(
        (a, b) =>
            a.start_dt.localeCompare(b.start_dt) ||
            a.original_start_dt.localeCompare(
                b.original_start_dt,
            ),
    );
}