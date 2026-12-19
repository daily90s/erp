import assert from "node:assert/strict";

import {
    SCHEDULE_REMINDER_MINUTES,
    isScheduleReminderMinutes,
} from "../src/features/schedules/reminder-policy";

import {
    validateScheduleInput,
} from "../src/features/schedules/validation";

import {
    buildScheduleReminderPlan,
    getScheduleReminderJobKey,
    getScheduleReminderWindow,
    getReminderOccurrences,
} from "../src/features/schedules/reminder-utils";

/**
 * DB 및 반복 계산 패키지 없이 알림 시간과 회차 예약 규칙을 검증합니다.
 */
const now = new Date("2026-12-19T00:00:00Z");
const start = "2026-12-20T00:00:00.000Z";

const input = {
    schedule_type: "PERSONAL",
    schedule_title: "알림 테스트",
    department_id: null,
    start_dt: start,
    end_dt: "2026-12-20T01:00:00.000Z",
    is_all_day: false,
    location: null,
    description: null,
    color_code: "BLUE",
};

// 미전달, 알림 해제, 시작 시간의 0분 설정을 서로 구분합니다.
const omitted = validateScheduleInput(input);
assert.ok(omitted.success);
assert.equal("reminder_minutes" in omitted.data, false);

const disabled = validateScheduleInput({
    ...input,
    reminder_minutes: null,
});
assert.ok(disabled.success);
assert.equal(disabled.data.reminder_minutes, null);

for (const minutes of SCHEDULE_REMINDER_MINUTES) {
    assert.equal(isScheduleReminderMinutes(minutes), true);

    const result = validateScheduleInput({
        ...input,
        reminder_minutes: minutes,
    });

    assert.ok(result.success);
    assert.equal(result.data.reminder_minutes, minutes);
}

for (const invalid of [-1, 1, 15, 30.5, "10", true]) {
    assert.equal(validateScheduleInput({
        ...input,
        reminder_minutes: invalid,
    }).success, false);
}

console.log("[PASS] 알림 안 함, 미전달, 0분 및 허용 시간 검증");

// 예약 시작 전 시간 및 발송 만료 시각 계산
const plan = buildScheduleReminderPlan(
    start,
    null,
    start,
    30,
    now
);
assert.ok(plan);
assert.equal(plan.scheduledDt.toISOString(), "2026-12-19T23:30:00.000Z");
assert.equal(plan.expireDt.toISOString(), "2026-12-20T00:05:00.000Z");

const atStart = buildScheduleReminderPlan(start, null, start, 0, now);
assert.ok(atStart);
assert.equal(atStart.scheduledDt.toISOString(), start);

assert.equal(buildScheduleReminderPlan(
    start,
    null,
    start,
    30,
    new Date("2026-12-20T00:05:00Z")
), null);

const window = getScheduleReminderWindow(now, 1440);
assert.equal(window.to.toISOString(), "2026-12-27T00:00:00.000Z");

console.log("[PASS] 예약 일시, 만료 및 반복 보충 범위 계산");

// 최초 회차와 단일 일정은 중복 방지 키를 공유합니다.
assert.equal(getScheduleReminderJobKey(start, null), "SINGLE");
assert.equal(getScheduleReminderJobKey(start, start), "SINGLE");

const second = "2026-12-21T00:00:00.000Z";
const moved = buildScheduleReminderPlan(
    start,
    second,
    "2026-12-22T00:00:00.000Z",
    10,
    now
);
assert.ok(moved);

assert.equal(moved.jobKey, "OCCURRENCE:" + second);
assert.equal(moved.scheduledDt.toISOString(), "2026-12-21T23:50:00.000Z");
assert.equal(moved.payload.original_start_dt, second);

// 취소된 회차 제외 및 조회 범위 외부에서 내부로 이동한 회차 반영
const occurrences = getReminderOccurrences(
    [start, second],
    [
        {
            original_start_dt: new Date(start),
            exception_type: "CANCELLED",
            override_start_dt: null,
        },
        {
            original_start_dt: new Date(second),
            exception_type: "MODIFIED",
            override_start_dt: new Date("2026-12-30T00:00:00.000Z"),
        },
        {
            original_start_dt: new Date("2026-12-31T00:00:00.000Z"),
            exception_type: "MODIFIED",
            override_start_dt: new Date("2026-12-22T00:00:00.000Z"),
        },
    ],
    window.from,
    window.to
);

assert.deepEqual(occurrences, [{
    originalStartDt: "2026-12-31T00:00:00.000Z",
    startDt: "2026-12-22T00:00:00.000Z",
}]);

console.log("[PASS] 단일/반복 최초 회차 중복 방지 및 이동·취소 예외 계산");
console.log("일정 알림 설정 검증 완료");
