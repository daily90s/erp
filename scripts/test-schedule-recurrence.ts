import assert from "node:assert/strict";

import {
    getScheduleOccurrences,
} from "@/features/schedules/recurrence-utils";

import {
    getKoreanDateKey,
} from "@/features/schedules/calendar-utils";

import type {
    ScheduleRecurrence,
} from "@/features/schedules/types";

import {
    getScheduleOccurrencesWithExceptions,
} from "@/features/schedules/recurrence-exceptions";

import {
    isScheduleOccurrenceStart,
} from "@/features/schedules/recurrence-utils";

import type {
    ScheduleRecurrenceException,
} from "@/features/schedules/types";

/**
 * 테스트용 기본 반복 설정
 */
function createRecurrence(
    overrides: Partial<ScheduleRecurrence>,
): ScheduleRecurrence {
    return {
        frequency: "DAILY",
        repeat_interval: 1,
        repeat_weekdays: null,
        end_type: "NEVER",
        repeat_until: null,
        repeat_count: null,
        ...overrides,
    };
}


/**
 * 반복 회차의 한국 기준 날짜 반환
 */
function getDates(
    occurrences: ReturnType<typeof getScheduleOccurrences>,
): string[] {
    return occurrences.map((item) =>
        getKoreanDateKey(new Date(item.start_dt)),
    );
}


const schedule = {
    start_dt: "2026-12-17T09:00:00+09:00",
    end_dt: "2026-12-17T10:00:00+09:00",
};

const query = {
    start_dt: "2026-12-01T00:00:00+09:00",
    end_dt: "2027-01-05T00:00:00+09:00",
};


/**
 * 1. 매일 반복 및 반복 횟수
 */
const daily = getScheduleOccurrences(
    schedule,
    createRecurrence({
        end_type: "COUNT",
        repeat_count: 3,
    }),
    query,
);

assert.deepEqual(
    getDates(daily),
    [
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
    ],
);

assert.equal(
    daily[0].start_dt,
    "2026-12-17T00:00:00.000Z",
);

assert.equal(
    daily[0].end_dt,
    "2026-12-17T01:00:00.000Z",
);

console.log("[PASS] 매일 반복 및 시간 유지");


/**
 * 2. 매주 반복
 */
const weekly = getScheduleOccurrences(
    schedule,
    createRecurrence({
        frequency: "WEEKLY",
        repeat_weekdays: ["TH"],
        end_type: "COUNT",
        repeat_count: 3,
    }),
    query,
);

assert.deepEqual(
    getDates(weekly),
    [
        "2026-12-17",
        "2026-12-24",
        "2026-12-31",
    ],
);

console.log("[PASS] 매주 반복");


/**
 * 3. 격주 및 복수 요일 반복
 */
const biweekly = getScheduleOccurrences(
    schedule,
    createRecurrence({
        frequency: "WEEKLY",
        repeat_interval: 2,
        repeat_weekdays: ["TH", "FR"],
        end_type: "COUNT",
        repeat_count: 4,
    }),
    query,
);

assert.deepEqual(
    getDates(biweekly),
    [
        "2026-12-17",
        "2026-12-18",
        "2026-12-31",
        "2027-01-01",
    ],
);

console.log("[PASS] 격주 및 복수 요일 반복");


/**
 * 4. 반복 종료일 포함
 */
const until = getScheduleOccurrences(
    schedule,
    createRecurrence({
        end_type: "UNTIL",
        repeat_until: "2026-12-19",
    }),
    query,
);

assert.deepEqual(
    getDates(until),
    [
        "2026-12-17",
        "2026-12-18",
        "2026-12-19",
    ],
);

console.log("[PASS] 반복 종료일 포함");


/**
 * 5. 매월 반복 및 존재하지 않는 날짜 제외
 */
const monthly = getScheduleOccurrences(
    {
        start_dt: "2027-01-31T09:00:00+09:00",
        end_dt: "2027-01-31T10:00:00+09:00",
    },
    createRecurrence({
        frequency: "MONTHLY",
    }),
    {
        start_dt: "2027-01-01T00:00:00+09:00",
        end_dt: "2027-04-01T00:00:00+09:00",
    },
);

assert.deepEqual(
    getDates(monthly),
    [
        "2027-01-31",
        "2027-03-31",
    ],
);

console.log("[PASS] 매월 반복");


/**
 * 6. 매년 반복 및 윤년 처리
 */
const yearly = getScheduleOccurrences(
    {
        start_dt: "2028-02-29T09:00:00+09:00",
        end_dt: "2028-02-29T10:00:00+09:00",
    },
    createRecurrence({
        frequency: "YEARLY",
        end_type: "COUNT",
        repeat_count: 2,
    }),
    {
        start_dt: "2032-02-01T00:00:00+09:00",
        end_dt: "2032-03-01T00:00:00+09:00",
    },
);

assert.deepEqual(
    getDates(yearly),
    ["2032-02-29"],
);

console.log("[PASS] 매년 반복 및 윤년 처리");


/**
 * 7. 종료 없는 반복 및 조회 범위 제한
 */
const never = getScheduleOccurrences(
    schedule,
    createRecurrence({}),
    {
        start_dt: "2026-12-20T00:00:00+09:00",
        end_dt: "2026-12-23T00:00:00+09:00",
    },
);

assert.deepEqual(
    getDates(never),
    [
        "2026-12-20",
        "2026-12-21",
        "2026-12-22",
    ],
);

console.log("[PASS] 종료 없는 반복 및 조회 범위 제한");


/**
 * 8. 조회 기간 이전에 시작한 일정 포함
 */
const overlapping = getScheduleOccurrences(
    {
        start_dt: "2026-12-17T00:00:00+09:00",
        end_dt: "2026-12-19T00:00:00+09:00",
    },
    createRecurrence({
        end_type: "COUNT",
        repeat_count: 1,
    }),
    {
        start_dt: "2026-12-18T00:00:00+09:00",
        end_dt: "2026-12-19T00:00:00+09:00",
    },
);

assert.deepEqual(
    getDates(overlapping),
    ["2026-12-17"],
);

console.log("[PASS] 조회 기간 중첩 처리");


console.log("\n반복 일정 계산 테스트 완료");

/**
 * 개별 회차 예외 처리 테스트용 일정
 */
const exceptionSchedule = {
    ...schedule,

    schedule_title: "정기 회의",
    is_all_day: false,
    location: "회의실 A",
    description: "정기 업무 회의",
    color_code: "BLUE" as const,
};

const exceptionRecurrence = createRecurrence({
    end_type: "COUNT",
    repeat_count: 3,
});

const modifiedException: ScheduleRecurrenceException = {
    original_start_dt: "2026-12-19T00:00:00.000Z",
    exception_type: "MODIFIED",

    override_title: "변경된 회의",
    override_start_dt: "2026-12-21T05:00:00.000Z",
    override_end_dt: "2026-12-21T06:00:00.000Z",
    override_is_all_day: false,
    override_location: null,
    override_description: null,
    override_color_code: "GREEN",
};


/**
 * 9. 실제 반복 회차 식별
 */
assert.equal(
    isScheduleOccurrenceStart(
        schedule,
        exceptionRecurrence,
        "2026-12-17T00:00:00.000Z",
    ),
    true,
);

assert.equal(
    isScheduleOccurrenceStart(
        schedule,
        exceptionRecurrence,
        "2026-12-20T00:00:00.000Z",
    ),
    false,
);

assert.equal(
    isScheduleOccurrenceStart(
        schedule,
        exceptionRecurrence,
        "2026-12-17T01:00:00.000Z",
    ),
    false,
);

console.log("[PASS] 실제 반복 회차 식별");


/**
 * 10. 특정 회차 삭제
 */
const cancelled = getScheduleOccurrencesWithExceptions(
    exceptionSchedule,
    exceptionRecurrence,
    [
        {
            original_start_dt:
                "2026-12-18T00:00:00.000Z",

            exception_type: "CANCELLED",
        },
    ],
    query,
);

assert.deepEqual(
    getDates(cancelled),
    [
        "2026-12-17",
        "2026-12-19",
    ],
);

console.log("[PASS] 특정 회차 삭제");


/**
 * 11. 특정 회차 수정 및 날짜 이동
 */
const modified = getScheduleOccurrencesWithExceptions(
    exceptionSchedule,
    exceptionRecurrence,
    [modifiedException],
    query,
);

assert.deepEqual(
    getDates(modified),
    [
        "2026-12-17",
        "2026-12-18",
        "2026-12-21",
    ],
);

const modifiedItem = modified.find(
    (item) => item.is_exception,
);

assert.ok(modifiedItem);

assert.equal(
    modifiedItem.schedule_title,
    "변경된 회의",
);

assert.equal(
    modifiedItem.original_start_dt,
    "2026-12-19T00:00:00.000Z",
);

assert.equal(
    modifiedItem.location,
    null,
);

assert.equal(
    modifiedItem.description,
    null,
);

assert.equal(
    modifiedItem.color_code,
    "GREEN",
);

console.log("[PASS] 특정 회차 수정 및 날짜 이동");


/**
 * 12. 조회 범위 밖에서 내부로 이동한 회차
 */
const movedIn = getScheduleOccurrencesWithExceptions(
    exceptionSchedule,
    exceptionRecurrence,
    [modifiedException],
    {
        start_dt: "2026-12-21T00:00:00+09:00",
        end_dt: "2026-12-22T00:00:00+09:00",
    },
);

assert.deepEqual(
    getDates(movedIn),
    ["2026-12-21"],
);

console.log("[PASS] 조회 범위 내부로 이동");


/**
 * 13. 조회 범위 내부에서 밖으로 이동한 회차
 */
const movedOut = getScheduleOccurrencesWithExceptions(
    exceptionSchedule,
    exceptionRecurrence,
    [modifiedException],
    {
        start_dt: "2026-12-19T00:00:00+09:00",
        end_dt: "2026-12-20T00:00:00+09:00",
    },
);

assert.equal(movedOut.length, 0);

console.log("[PASS] 조회 범위 외부로 이동");


console.log("\n반복 일정 및 예외 처리 테스트 완료");