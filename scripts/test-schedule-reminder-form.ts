import assert from "node:assert/strict";

import {
    buildScheduleInput,
    buildScheduleReminderInput,
    createScheduleFormValues,
    getScheduleFormValues,
    type ScheduleModalDetail,
    type ScheduleScopeOption,
} from "../src/features/schedules/schedule-form";

import {
    SCHEDULE_REMINDER_LABELS,
    SCHEDULE_REMINDER_MINUTES,
    type ScheduleReminderMinutes,
} from "../src/features/schedules/reminder-policy";

import {
    validateScheduleInput,
} from "../src/features/schedules/validation";

import type {
    ScheduleInput,
    ScheduleRecurrence,
} from "../src/features/schedules/types";

/** 신규 개인 일정 등록 테스트에 사용할 공통 범위와 시간 */
const scopes: ScheduleScopeOption[] = [{
    schedule_type: "PERSONAL",
    department_id: null,
    label: "개인 일정",
}];

const selection = {
    start_dt: "2026-12-21T01:00:00.000Z",
    end_dt: "2026-12-21T02:00:00.000Z",
    is_all_day: false,
};

/** 입력 폼 변환 이후 실제 서버 입력 검증도 동일하게 수행한다. */
function validate(input: ScheduleInput): ScheduleInput {
    const result = validateScheduleInput(input);

    if (!result.success) {
        throw new Error(result.message);
    }

    return result.data;
}

/** 알림 안 함과 허용된 모든 분 단위 설정을 신규 등록 요청에 반영한다. */
const created = createScheduleFormValues(selection, scopes);
created.title = "업무 회의";

assert.equal(created.reminderMinutes, null);

for (const minutes of [null, ...SCHEDULE_REMINDER_MINUTES]) {
    const values = {
        ...created,
        reminderMinutes: minutes,
    };

    const request = validate(buildScheduleInput(values, scopes));

    assert.equal(request.reminder_minutes, minutes);

    if (minutes !== null) {
        assert.ok(SCHEDULE_REMINDER_LABELS[minutes]);
    }
}

console.log("[PASS] 신규 일정 기본값 및 전체 알림 시간 입력");

/** 기존 일정의 0분 설정을 조회하고 수정 시 미전달과 해제를 구분한다. */
const original: ScheduleModalDetail = {
    ...buildScheduleInput(created, scopes),
    reminder_minutes: 0,
    schedule_id: 1,
    employee_name: "작성자",
    department_name: null,
    access: {
        can_update: true,
        can_delete: true,
    },
};

const editing = getScheduleFormValues(original);

assert.equal(editing.reminderMinutes, 0);
assert.equal("reminder_minutes" in validate(
    buildScheduleInput({
        ...editing,
        title: "회의 제목 변경",
    }, scopes, original)
), false);

assert.equal(validate(buildScheduleInput({
    ...editing,
    reminderMinutes: null,
}, scopes, original)).reminder_minutes, null);

assert.equal(validate(buildScheduleInput({
    ...editing,
    reminderMinutes: 10,
}, scopes, original)).reminder_minutes, 10);

assert.equal(getScheduleFormValues({
    ...original,
    reminder_minutes: undefined,
}).reminderMinutes, null);

console.log("[PASS] 알림 0분 조회, 변경, 미전달 유지 및 명시적 해제");

/** 반복 회차에 직접 알림 설정이 전달되지 않는지 확인한다. */
const recurrence: ScheduleRecurrence = {
    frequency: "DAILY",
    repeat_interval: 1,
    repeat_weekdays: null,
    end_type: "COUNT",
    repeat_until: null,
    repeat_count: 3,
};

const series: ScheduleModalDetail = {
    ...original,
    reminder_minutes: 10,
    recurrence,
};

const occurrence: ScheduleModalDetail = {
    ...series,
    original_start_dt: "2026-12-22T01:00:00.000Z",
    start_dt: "2026-12-22T01:00:00.000Z",
    end_dt: "2026-12-22T02:00:00.000Z",
    series,
};

const occurrenceValues = getScheduleFormValues(occurrence);
assert.equal(occurrenceValues.reminderMinutes, 10);

assert.equal("reminder_minutes" in buildScheduleInput({
    ...occurrenceValues,
    recurrence: null,
    reminderMinutes: 30,
}, scopes, occurrence), false);

const seriesValues = getScheduleFormValues(series);

assert.equal(validate(buildScheduleInput({
    ...seriesValues,
    reminderMinutes: 30,
}, scopes, series)).reminder_minutes, 30);

// 전체 반복 설정만 저장하는 경로에서도 동일한 변환 함수를 사용한다.
assert.deepEqual(buildScheduleReminderInput(10, series), {});
assert.deepEqual(buildScheduleReminderInput(null, series), {
    reminder_minutes: null,
});
assert.deepEqual(buildScheduleReminderInput(0, series), {
    reminder_minutes: 0,
});

console.log("[PASS] 개별 반복 회차 설정 유지 및 전체 반복 일정 변경");

/** 종일 일정의 알림 시간도 시작일 자정 기준으로 유지된다. */
const allDay = createScheduleFormValues({
    start_dt: "2026-12-20T15:00:00.000Z",
    end_dt: "2026-12-21T15:00:00.000Z",
    is_all_day: true,
}, scopes);

const allDayRequest = validate(buildScheduleInput({
    ...allDay,
    title: "종일 일정",
    reminderMinutes: 1440,
}, scopes));

assert.equal(allDayRequest.start_dt, "2026-12-20T15:00:00.000Z");
assert.equal(allDayRequest.reminder_minutes, 1440);

console.log("[PASS] 종일 일정의 시작 시각 및 하루 전 알림 설정");

/** 허용되지 않은 알림 시간은 API 요청 생성 단계에서 거부한다. */
assert.throws(() => buildScheduleReminderInput(
    15 as ScheduleReminderMinutes
), /알림 시간/);

console.log("[PASS] 허용되지 않은 알림 시간 입력 거부");
console.log("일정 알림 폼 연동 테스트 완료");
