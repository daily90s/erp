import assert from "node:assert/strict";

import {
    readScheduleReminderPayload,
    isCurrentScheduleReminderJob,
    buildScheduleReminderNotification,
} from "../src/features/schedules/reminder-dispatch-utils";

import {
    buildScheduleReminderPlan,
} from "../src/features/schedules/reminder-utils";

import {
    normalizeNotificationInput,
} from "../src/features/notifications/validation";

/**
 * 예약 작업 데이터와 최신 일정의 일치 여부를 DB 없이 검사합니다.
 */
const start = "2026-12-21T01:00:00.000Z";
const now = new Date("2026-12-21T00:55:00.000Z");

const plan = buildScheduleReminderPlan(
    start,
    null,
    start,
    5,
    now
);

assert.ok(plan);

assert.deepEqual(readScheduleReminderPayload(plan.payload), {
    originalStartDt: null,
    occurrenceStartDt: start,
    minutes: 5,
});

for (const invalid of [
    null,
    {},
    [],
    { ...plan.payload, reminder_minutes: "5" },
    { ...plan.payload, reminder_minutes: 15 },
    { ...plan.payload, original_start_dt: "invalid" },
    { ...plan.payload, occurrence_start_dt: null },
]) {
    assert.equal(readScheduleReminderPayload(invalid), null);
}

console.log("[PASS] 예약 작업 JSON 데이터 검증");

// 단일 일정 및 이동된 반복 회차의 예상 작업 식별값 검사
assert.equal(isCurrentScheduleReminderJob(
    plan,
    start,
    null,
    start,
    5,
    now
), true);

assert.equal(isCurrentScheduleReminderJob(
    plan,
    start,
    null,
    start,
    10,
    now
), false);

assert.equal(isCurrentScheduleReminderJob(
    plan,
    start,
    null,
    "2026-12-21T02:00:00.000Z",
    5,
    now
), false);

assert.equal(isCurrentScheduleReminderJob(
    plan,
    start,
    null,
    start,
    5,
    new Date("2026-12-21T00:54:59.000Z")
), false);

assert.equal(isCurrentScheduleReminderJob(
    plan,
    start,
    null,
    start,
    5,
    new Date("2026-12-21T01:05:00.000Z")
), false);

const original = "2026-12-22T01:00:00.000Z";
const moved = "2026-12-23T01:00:00.000Z";
const movedNow = new Date("2026-12-23T00:55:00.000Z");

const movedPlan = buildScheduleReminderPlan(
    start,
    original,
    moved,
    5,
    movedNow
);

assert.ok(movedPlan);
assert.equal(isCurrentScheduleReminderJob(
    movedPlan,
    start,
    original,
    moved,
    5,
    movedNow
), true);

assert.equal(isCurrentScheduleReminderJob(
    movedPlan,
    start,
    null,
    moved,
    5,
    movedNow
), false);

console.log("[PASS] 일정 이동, 설정 변경, 미래 및 만료 작업 차단");

// 알림 문구와 기존 공통 알림 입력 규칙 일치 여부 확인
const schedule = {
    schedule_id: 1,
    schedule_title: "업무 회의",
    start_dt: start,
    end_dt: "2026-12-21T02:00:00.000Z",
    is_all_day: false,
};

const notification = normalizeNotificationInput(
    buildScheduleReminderNotification(
        schedule,
        null,
        5,
        [1, 2, 2],
        now
    )
);

assert.deepEqual(notification.userIds, [1, 2]);
assert.equal(notification.notificationType, "SCHEDULE_REMINDER");
assert.equal(notification.sourceType, "SCHEDULE");
assert.equal(notification.sourceId, 1);
assert.equal(notification.actorEmployeeId, null);
assert.ok(notification.message.includes("10:00"));
assert.ok(notification.message.includes("5분 전"));

const delayed = buildScheduleReminderNotification(
    schedule,
    null,
    5,
    [1],
    new Date("2026-12-21T01:01:00Z")
);

assert.ok(delayed.message.includes("일정 시작 시간이 도래했습니다."));

console.log("[PASS] 한국 시간 기준 발송 문구 및 공통 알림 입력 검증");
console.log("일정 예약 알림 실행 정책 테스트 완료");
