import assert from "node:assert/strict";

import { validateScheduleInput } from "@/features/schedules/validation";
import {
    buildScheduleInput,
    createScheduleFormValues,
    getScheduleFormValues,
    type ScheduleScopeOption,
} from "@/features/schedules/schedule-form";
import { toCalendarEvent } from "@/features/schedules/calendar-utils";
import type { ScheduleInput } from "@/features/schedules/types";

const base: ScheduleInput = {
    schedule_type: "DEPARTMENT",
    department_id: 2,
    schedule_title: "회의",
    start_dt: "2026-12-17T09:00:00+09:00",
    end_dt: "2026-12-17T10:00:00+09:00",
    is_all_day: false,
    location: null,
    description: null,
    color_code: "BLUE",
};

function validInput(input: unknown): ScheduleInput {
    const result = validateScheduleInput(input);
    if (!result.success) throw new Error(result.message);
    return result.data;
}

const cases: [string, () => void][] = [
    ["정상 참석자", () => assert.deepEqual(validInput({ ...base, attendee_ids: [3, 4] }).attendee_ids, [3, 4])],
    ["참석자 미전달 유지", () => assert.equal("attendee_ids" in validInput(base), false)],
    ["참석자 중복 거부", () => assert.equal(validateScheduleInput({ ...base, attendee_ids: [3, 3] }).success, false)],
    ["개인 일정 참석자 거부", () => assert.equal(validateScheduleInput({ ...base, schedule_type: "PERSONAL", department_id: null, attendee_ids: [3] }).success, false)],
    ["잘못된 참석자 ID 거부", () => assert.equal(validateScheduleInput({ ...base, attendee_ids: [-3] }).success, false)],
    ["참석자 최대 100명", () => assert.equal(validateScheduleInput({ ...base, attendee_ids: Array.from({ length: 101 }, (_, i) => i + 1) }).success, false)],
    ["참석자 전체 해제 구분", () => assert.deepEqual(validInput({ ...base, attendee_ids: [] }).attendee_ids, [])],
    ["반복 입력 정규화", () => assert.deepEqual(validInput({
        ...base,
        recurrence: { frequency: "WEEKLY", repeat_interval: 1, repeat_weekdays: ["TH"], end_type: "COUNT", repeat_until: null, repeat_count: 3 },
    }).recurrence?.repeat_weekdays, ["TH"])],
    ["캘린더 회차 ID 구분", () => assert.notEqual(
        toCalendarEvent({ ...base, schedule_id: 1, original_start_dt: "2026-12-17T00:00:00.000Z" }).id,
        toCalendarEvent({ ...base, schedule_id: 1, original_start_dt: "2026-12-24T00:00:00.000Z" }).id,
    )],
    ["폼 참석자 입력 및 조회", () => {
        const scopes: ScheduleScopeOption[] = [{ schedule_type: "DEPARTMENT", department_id: 2, label: "테스트" }];
        const values = createScheduleFormValues(base, scopes);
        values.title = "회의";
        values.attendeeIds = [3];
        assert.deepEqual(buildScheduleInput(values, scopes).attendee_ids, [3]);
        const edit = getScheduleFormValues({
            ...base, schedule_id: 1, employee_name: "작성자",
            department_name: "부서", access: { can_update: true, can_delete: true },
            attendee_ids: [3],
        });
        assert.deepEqual(edit.attendeeIds, [3]);
    }],
];

for (const [name, test] of cases) {
    test();
    console.log(`[PASS] ${name}`);
}
console.log("일정 확장 입력 테스트 완료");
