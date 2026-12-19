import assert from "node:assert/strict";

import {
    getScheduleAttendeeChanges,
    hasScheduleNotificationChanges,
    buildScheduleNotificationContent,
    formatScheduleNotificationPeriod,
} from "../src/features/schedules/notification-utils";

import {
    NOTIFICATION_TYPES,
} from "../src/features/notifications/policy";

import {
    normalizeNotificationInput,
} from "../src/features/notifications/validation";

/**
 * DB 없이 일정 즉시 알림의 대상 구분과 변경 조건을 검증합니다.
 */
const changes = getScheduleAttendeeChanges(
    [1, 2, 3],
    [2, 3, 4]
);

assert.deepEqual(changes, {
    added: [4],
    retained: [2, 3],
    removed: [1],
});

assert.deepEqual(
    getScheduleAttendeeChanges([1, 1], [1, 2, 2]),
    {
        added: [2],
        retained: [1],
        removed: [],
    }
);

assert.deepEqual(
    getScheduleAttendeeChanges([1, 2], []),
    {
        added: [],
        retained: [],
        removed: [1, 2],
    }
);

console.log("[PASS] 신규·유지·제외 참석자 중복 없는 구분");

const schedule = {
    schedule_id: 1,
    schedule_title: "업무 회의",
    start_dt: "2026-12-21T01:00:00.000Z",
    end_dt: "2026-12-21T02:00:00.000Z",
    is_all_day: false,
    location: null,
    description: null,
    color_code: "BLUE",
    reminder_minutes: 10,
};

// 실제 업무 내용이 달라진 경우에만 기존 참석자에게 변경 알림 발송
assert.equal(hasScheduleNotificationChanges(schedule, schedule), false);
assert.equal(hasScheduleNotificationChanges(
    schedule,
    { ...schedule, schedule_title: "변경된 회의" }
), true);
assert.equal(hasScheduleNotificationChanges(
    schedule,
    { ...schedule, start_dt: "2026-12-21T10:00:00+09:00" }
), false);
assert.equal(hasScheduleNotificationChanges(
    schedule,
    { ...schedule, location: "회의실" }
), true);
assert.equal(hasScheduleNotificationChanges(
    schedule,
    { ...schedule, description: "변경된 내용" }
), true);
assert.equal(hasScheduleNotificationChanges(schedule, schedule, true), true);

const cosmeticChange = {
    ...schedule,
    color_code: "PINK",
    reminder_minutes: 30,
};
assert.equal(hasScheduleNotificationChanges(schedule, cosmeticChange), false);

console.log("[PASS] 실제 내용 변경 및 색상·예약 설정 변경 구분");

// 알림 유형, 원본 업무 및 이동 경로 검증
const actions = [
    ["INVITATION", NOTIFICATION_TYPES.SCHEDULE_INVITATION],
    ["UPDATED", NOTIFICATION_TYPES.SCHEDULE_UPDATED],
    ["DELETED", NOTIFICATION_TYPES.SCHEDULE_DELETED],
    ["REMOVED", NOTIFICATION_TYPES.SCHEDULE_DELETED],
] as const;

for (const [action, type] of actions) {
    const content = buildScheduleNotificationContent(
        action,
        schedule,
        "SERIES"
    );

    assert.equal(content.notificationType, type);
    assert.ok(content.message.includes("반복 일정 전체"));
    assert.ok(content.message.includes("업무 회의"));
    assert.ok(content.message.includes("10:00"));
    assert.ok(content.message.includes("11:00"));

    assert.equal(
        normalizeNotificationInput({
            ...content,
            sourceType: "SCHEDULE",
            sourceId: schedule.schedule_id,
            actorEmployeeId: 1,
            userIds: [2],
        }).sourceId,
        schedule.schedule_id
    );

    assert.equal(
        content.targetPath,
        action === "DELETED" || action === "REMOVED"
            ? null
            : "/schedules"
    );
}

// 종일 일정의 배타적 종료일은 화면 표시에서 차감됩니다.
const allDay = {
    ...schedule,
    start_dt: "2026-12-20T15:00:00.000Z",
    end_dt: "2026-12-21T15:00:00.000Z",
    is_all_day: true,
};
const period = formatScheduleNotificationPeriod(allDay);
assert.ok(period.includes("종일"));
assert.equal(period.includes("~"), false);

const occurrence = buildScheduleNotificationContent(
    "DELETED",
    schedule,
    "OCCURRENCE"
);
assert.equal(occurrence.title, "일정 회차 취소");
assert.ok(occurrence.message.includes("개별 회차"));

console.log("[PASS] 알림 유형 및 한국 시간·종일·반복 회차 문구");
console.log("일정 즉시 알림 정책 테스트 완료");
