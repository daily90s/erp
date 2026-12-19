import assert from "node:assert/strict";

import {
    NOTIFICATION_JOB_TYPES,
    NOTIFICATION_JOB_STATUSES as STATUS,
} from "../src/features/notification-jobs/policy";

import {
    NOTIFICATION_SOURCE_TYPES,
} from "../src/features/notifications/policy";

import {
    normalizeNotificationJobInput,
    validateCancelNotificationJobs,
    getNotificationJobFailurePlan,
} from "../src/features/notification-jobs/validation";

/**
 * DB 없이 예약 작업 입력과 재시도 시각 계산을 검증합니다.
 */
const now = new Date("2026-12-19T05:00:00.000Z");

const input = {
    sourceType: NOTIFICATION_SOURCE_TYPES.SCHEDULE,
    sourceId: 1,
    jobType: NOTIFICATION_JOB_TYPES.SCHEDULE_REMINDER,
    jobKey: "SINGLE",
    scheduledDt: new Date(now.getTime() + 123),
    expireDt: new Date(now.getTime() + 60_000),
    payload: {
        reminder_minutes: 10,
    },
};

const normalized = normalizeNotificationJobInput(input);

// 예약 시간은 DB DATETIME(0) 정밀도에 맞추어 저장합니다.
assert.equal(
    normalized.scheduledDt.getTime(),
    now.getTime()
);
assert.equal(normalized.replaceExisting, false);
assert.equal(normalized.actorEmployeeId, null);

assert.throws(() => normalizeNotificationJobInput({
    ...input,
    sourceId: 0,
}));
assert.throws(() => normalizeNotificationJobInput({
    ...input,
    jobKey: "invalid key",
}));
assert.throws(() => normalizeNotificationJobInput({
    ...input,
    jobKey: "X".repeat(101),
}));
assert.throws(() => normalizeNotificationJobInput({
    ...input,
    scheduledDt: new Date("invalid"),
}));
assert.throws(() => normalizeNotificationJobInput({
    ...input,
    expireDt: now,
}));
assert.throws(() => normalizeNotificationJobInput({
    ...input,
    payload: {
        text: "X".repeat(16_384),
    },
}));
assert.throws(() => validateCancelNotificationJobs({
    ...input,
    jobKey: "",
}));
console.log("[PASS] 예약 작업 입력, 취소 범위 및 시간 정밀도");

// 1회 실패는 30초, 2회 실패는 60초 후 재시도합니다.
const first = getNotificationJobFailurePlan(0, now, null);
assert.equal(first.status, STATUS.PENDING);
assert.equal(first.failureCount, 1);
assert.equal(first.nextAttemptDt.getTime(), now.getTime() + 30_000);

const second = getNotificationJobFailurePlan(1, now, null);
assert.equal(second.status, STATUS.PENDING);
assert.equal(second.failureCount, 2);
assert.equal(second.nextAttemptDt.getTime(), now.getTime() + 60_000);

const third = getNotificationJobFailurePlan(2, now, null);
assert.equal(third.status, STATUS.FAILED);
assert.equal(third.failureCount, 3);

const expired = getNotificationJobFailurePlan(
    0,
    now,
    new Date(now.getTime() + 30_000)
);
assert.equal(expired.status, STATUS.CANCELLED);
assert.throws(() => getNotificationJobFailurePlan(3, now, null));

console.log("[PASS] 재시도 대기, 실패 한도 및 발송 만료");
console.log("예약 알림 작업 입력 테스트 완료");
