import { RRule } from "rrule";
import { Temporal } from "temporal-polyfill";

import {
    SCHEDULE_RECURRENCE_END_TYPES,
    type Schedule,
    type ScheduleQuery,
    type ScheduleRecurrence,
    type ScheduleRecurrenceFrequency,
    type ScheduleRecurrenceWeekday,
} from "@/features/schedules/types";

import {
    CALENDAR_SETTINGS,
} from "@/features/schedules/schedule-policy";

import {
    validateScheduleRecurrence,
} from "@/features/schedules/validation";


/**
 * 반복 주기와 RRule 주기 매핑
 */
const RECURRENCE_FREQUENCIES: Readonly<
    Record<ScheduleRecurrenceFrequency, number>
> = {
    DAILY: RRule.DAILY,
    WEEKLY: RRule.WEEKLY,
    MONTHLY: RRule.MONTHLY,
    YEARLY: RRule.YEARLY,
};


/**
 * 반복 요일과 RRule 요일 매핑
 */
const RECURRENCE_WEEKDAYS = {
    MO: RRule.MO,
    TU: RRule.TU,
    WE: RRule.WE,
    TH: RRule.TH,
    FR: RRule.FR,
    SA: RRule.SA,
    SU: RRule.SU,
} satisfies Record<
    ScheduleRecurrenceWeekday,
    typeof RRule.MO
>;


/**
 * 반복 일정 회차 정보
 *
 * original_start_dt는 특정 반복 회차를 식별한다.
 * 회차 시간이 변경되더라도 최초 회차 시작값은 유지한다.
 */
export interface ScheduleOccurrence {
    original_start_dt: string;

    start_dt: string;
    end_dt: string;
}


/**
 * 실제 일시를 한국 시간 기준 반복 계산용 일시로 변환
 */
function toRuleDate(date: Date): Date {
    const localDateTime = Temporal.Instant
        .fromEpochMilliseconds(date.getTime())
        .toZonedDateTimeISO(CALENDAR_SETTINGS.TIME_ZONE)
        .toPlainDateTime();

    return new Date(
        `${localDateTime.toString()}Z`,
    );
}


/**
 * 반복 계산용 일시를 실제 일시로 복원
 */
function fromRuleDate(date: Date): Date {
    const localDateTime = Temporal.PlainDateTime.from(
        date.toISOString().slice(0, -1),
    );

    const zonedDateTime = localDateTime.toZonedDateTime(
        CALENDAR_SETTINGS.TIME_ZONE,
    );

    return new Date(
        zonedDateTime.epochMilliseconds,
    );
}


/**
 * 일정 반복 규칙 생성
 */
function createScheduleRRule(
    startDate: Date,
    recurrence: ScheduleRecurrence,
): RRule {
    const result = validateScheduleRecurrence(
        recurrence,
        startDate,
    );

    if (!result.success) {
        throw new Error(result.message);
    }

    if (!result.data) {
        throw new Error("반복 일정 설정이 없습니다.");
    }

    const rule = result.data;

    return new RRule({
        dtstart: toRuleDate(startDate),

        freq: RECURRENCE_FREQUENCIES[
            rule.frequency
            ],

        interval: rule.repeat_interval,

        // 캘린더의 일요일 시작 기준과 일치
        wkst: RRule.SU,

        ...(rule.repeat_weekdays
            ? {
                byweekday: rule.repeat_weekdays.map(
                    (weekday) =>
                        RECURRENCE_WEEKDAYS[weekday],
                ),
            }
            : {}),

        ...(rule.end_type ===
        SCHEDULE_RECURRENCE_END_TYPES.UNTIL &&
        rule.repeat_until
            ? {
                until: new Date(
                    `${rule.repeat_until}T23:59:59Z`,
                ),
            }
            : {}),

        ...(rule.end_type ===
        SCHEDULE_RECURRENCE_END_TYPES.COUNT &&
        rule.repeat_count !== null
            ? {
                count: rule.repeat_count,
            }
            : {}),
    });
}


/**
 * 조회 기간에 해당하는 반복 일정 회차 계산
 *
 * - 일정 시작 및 종료 시간 유지
 * - 반복 종료일 포함
 * - 조회 종료 일시 제외
 * - 조회 시작일 이전에 시작하여
 *   조회 기간까지 이어지는 일정 포함
 */
export function getScheduleOccurrences(
    schedule: Pick<
        Schedule,
        "start_dt" | "end_dt"
    >,
    recurrence: ScheduleRecurrence,
    query: Pick<
        ScheduleQuery,
        "start_dt" | "end_dt"
    >,
): ScheduleOccurrence[] {
    const startDate = new Date(schedule.start_dt);
    const endDate = new Date(schedule.end_dt);

    const queryStart = new Date(query.start_dt);
    const queryEnd = new Date(query.end_dt);

    const startTime = startDate.getTime();
    const endTime = endDate.getTime();

    const queryStartTime = queryStart.getTime();
    const queryEndTime = queryEnd.getTime();

    if (
        !Number.isFinite(startTime) ||
        !Number.isFinite(endTime) ||
        !Number.isFinite(queryStartTime) ||
        !Number.isFinite(queryEndTime) ||
        endTime <= startTime ||
        queryEndTime <= queryStartTime
    ) {
        throw new Error(
            "반복 일정 날짜 정보가 올바르지 않습니다.",
        );
    }

    /**
     * 원본 일정의 진행 시간
     */
    const duration = endTime - startTime;

    /**
     * 조회 기간 이전에 시작한 일정도
     * 조회 범위에 걸쳐 있다면 포함한다.
     */
    const calculationStart = new Date(
        Math.max(
            startTime,
            queryStartTime - duration,
        ),
    );

    if (
        calculationStart.getTime() >= queryEndTime
    ) {
        return [];
    }

    const rule = createScheduleRRule(
        startDate,
        recurrence,
    );

    /**
     * 조회 범위에 해당하는 반복 시작 일시 계산
     */
    const dates = rule.between(
        toRuleDate(calculationStart),
        toRuleDate(queryEnd),
        true,
    );

    const occurrences: ScheduleOccurrence[] = [];

    for (const date of dates) {
        const occurrenceStart = fromRuleDate(date);

        const occurrenceEnd = new Date(
            occurrenceStart.getTime() + duration,
        );

        /**
         * 실제 조회 기간과 겹치는 회차만 포함
         */
        if (
            occurrenceStart.getTime() >= queryEndTime ||
            occurrenceEnd.getTime() <= queryStartTime
        ) {
            continue;
        }

        occurrences.push({
            original_start_dt:
                occurrenceStart.toISOString(),

            start_dt:
                occurrenceStart.toISOString(),

            end_dt:
                occurrenceEnd.toISOString(),
        });
    }

    return occurrences;
}

/**
 * 특정 시작 일시가 실제 반복 일정 회차인지 확인
 *
 * 존재하지 않는 반복 회차의 수정 및 삭제를 방지한다.
 */
export function isScheduleOccurrenceStart(
    schedule: Pick<Schedule, "start_dt">,
    recurrence: ScheduleRecurrence,
    originalStartDt: string,
): boolean {
    const startDate = new Date(schedule.start_dt);
    const targetDate = new Date(originalStartDt);

    if (
        !Number.isFinite(startDate.getTime()) ||
        !Number.isFinite(targetDate.getTime()) ||
        targetDate.getTime() < startDate.getTime()
    ) {
        return false;
    }

    const rule = createScheduleRRule(
        startDate,
        recurrence,
    );

    const next = rule.after(
        toRuleDate(targetDate),
        true,
    );

    return (
        next !== null &&
        fromRuleDate(next).getTime() ===
        targetDate.getTime()
    );
}

/**
 * 특정 구간 내에 시작하는 반복 회차의 시작 일시만 조회
 *
 * 달력 조회와 달리 회차의 종료 일시나 일정 지속 시간은 고려하지 않습니다.
 * 예약 알림은 실제 시작 시각을 기준으로 계산하므로
 * 긴 다일 일정 때문에 과거 회차까지 불필요하게 계산하지 않습니다.
 */
export function getScheduleOccurrenceStarts(
    schedule: Pick<Schedule, "start_dt">,
    recurrence: ScheduleRecurrence,
    from: Date,
    to: Date
): string[] {

    if (
        !Number.isFinite(from.getTime()) ||
        !Number.isFinite(to.getTime()) ||
        from.getTime() >= to.getTime()
    ) {
        throw new Error("반복 일정 시작 일시 조회 범위가 올바르지 않습니다.");
    }

    const startDate = new Date(schedule.start_dt);

    if (startDate.getTime() >= to.getTime()) {
        return [];
    }

    const rule = createScheduleRRule(
        startDate,
        recurrence
    );

    const lower = new Date(Math.max(
        startDate.getTime(),
        from.getTime()
    ));

    return rule.between(
        toRuleDate(lower),
        toRuleDate(to),
        true
    )
        .map(fromRuleDate)
        .filter((date) =>
            date.getTime() >= from.getTime() &&
            date.getTime() < to.getTime()
        )
        .map((date) => date.toISOString());
}
