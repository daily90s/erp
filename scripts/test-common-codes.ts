import assert from "node:assert/strict";
import {
    COMMON_CODE_SEEDS,
    EMPLOYMENT_STATUS,
    LEGACY_EMPLOYMENT_STATUS,
    getDefaultCodeLabel,
} from "../src/features/common-codes/constants";

import {
    isBuiltinCode,
    isProtectedGroup,
} from "../src/features/common-codes/policy";

import {
    validateCodeInput,
    validateGroupInput,
    validateCodeKey,
    validateId,
    validatePathId,
} from "../src/features/common-codes/validation";

import {
    SCHEDULE_TYPES,
    SCHEDULE_COLORS,
    SCHEDULE_RECURRENCE_FREQUENCIES,
    SCHEDULE_RECURRENCE_WEEKDAYS,
    SCHEDULE_RECURRENCE_END_TYPES,
    SCHEDULE_ATTENDEE_STATUSES,
    SCHEDULE_RECURRENCE_EXCEPTION_TYPES,
} from "../src/features/schedules/types";

import {
    CONSENT_TYPE,
} from "../src/features/terms/constants";

import {
    NOTIFICATION_TYPES,
    NOTIFICATION_SOURCE_TYPES,
} from "../src/features/notifications/policy";

import {
    NOTIFICATION_JOB_TYPES,
    NOTIFICATION_JOB_STATUSES,
} from "../src/features/notification-jobs/policy";

/**
 * DB/Redis 없이 내장 코드 카탈로그와 프로그램 실행 상수의 일치 여부를 검사한다.
 */
// 1. 초기 코드 그룹 및 상세코드 개수와 식별값 유일성 검사
assert.equal(COMMON_CODE_SEEDS.length, 16);
assert.equal(COMMON_CODE_SEEDS.reduce((sum, group) => sum + group.items.length, 0), 56);
assert.equal(new Set(COMMON_CODE_SEEDS.map(group => group.code)).size, 16);
for (const group of COMMON_CODE_SEEDS) {
    assert.equal(validateCodeKey(group.code), group.code);
    assert.equal(isProtectedGroup(group.code), true);
    assert.equal(new Set(group.items.map(item => item[0])).size, group.items.length);
    for (const [key, label] of group.items) {
        assert.equal(validateCodeKey(key), key);
        assert.ok(label);
    }
}
console.log("[PASS] 16개 그룹 및 56개 코드 유일성/보호 정책");

// 2. 업무 실행 상수와 DB 초기 코드 정의의 일치 여부 검사
const mappings = [
    ["EMPLOYMENT_STATUS", EMPLOYMENT_STATUS],
    ["SCHEDULE_TYPE", SCHEDULE_TYPES],
    ["SCHEDULE_COLOR", SCHEDULE_COLORS],
    ["SCHEDULE_RECURRENCE_FREQUENCY", SCHEDULE_RECURRENCE_FREQUENCIES],
    ["SCHEDULE_RECURRENCE_WEEKDAY", SCHEDULE_RECURRENCE_WEEKDAYS],
    ["SCHEDULE_RECURRENCE_END_TYPE", SCHEDULE_RECURRENCE_END_TYPES],
    ["SCHEDULE_ATTENDEE_STATUS", SCHEDULE_ATTENDEE_STATUSES],
    ["SCHEDULE_EXCEPTION_TYPE", SCHEDULE_RECURRENCE_EXCEPTION_TYPES],
    ["CONSENT_TYPE", CONSENT_TYPE],
    ["NOTIFICATION_TYPE", NOTIFICATION_TYPES],
    ["NOTIFICATION_SOURCE_TYPE", NOTIFICATION_SOURCE_TYPES],
    ["NOTIFICATION_JOB_TYPE", NOTIFICATION_JOB_TYPES],
    ["NOTIFICATION_JOB_STATUS", NOTIFICATION_JOB_STATUSES],
] as const;
for (const [group, values] of mappings) {
    assert.deepEqual([...Object.values(values)].sort(), COMMON_CODE_SEEDS.find(item => item.code === group)?.items.map(item => item[0]).sort());
}
assert.equal(isBuiltinCode("SCHEDULE_RECURRENCE_FREQUENCY", "BIWEEKLY"), false);
assert.equal(isBuiltinCode("SCHEDULE_RECURRENCE_FREQUENCY", "NONE"), false);
assert.equal(isBuiltinCode("EMPLOYMENT_STATUS", "재직"), false);
assert.equal(LEGACY_EMPLOYMENT_STATUS.재직, "EMPLOYED");
assert.equal(getDefaultCodeLabel("EMPLOYMENT_STATUS", "EMPLOYED"), "재직");
console.log("[PASS] 실행 상수와 카탈로그 일치/영문 저장 키");

// 3. 등록 및 수정 요청에 대한 입력값 검증
const group = {
    group_code: "CUSTOM",
    group_name: "사용자 정의",
    use_yn: "Y",
    remark: null
};
assert.deepEqual(validateGroupInput(group), group);
assert.throws(() => validateGroupInput({
    ...group,
    group_code: "한글"
}));
assert.throws(() => validateGroupInput({
    ...group,
    use_yn: "X"
}));
assert.throws(() => validateGroupInput({
    ...group,
    group_name: " "
}));
const code = {
    code_group_id: 1,
    code: "SAMPLE",
    code_name: "예시",
    use_yn: "Y",
    sort_order: 10,
    remark: null
};
assert.deepEqual(validateCodeInput(code), code);
assert.throws(() => validateCodeInput({
    ...code,
    sort_order: -1
}));
assert.throws(() => validateCodeInput({
    ...code,
    sort_order: 1.5
}));
assert.throws(() => validateId(0));
assert.throws(() => validateId(2147483648));
console.log("[PASS] 그룹/상세코드 입력 검증");

// 4. 동적 API 경로의 식별값 형식 검증
assert.equal(validatePathId("12"), 12);
assert.throws(() => validatePathId("0x10"));
assert.throws(() => validatePathId("1e2"));
console.log("[PASS] 경로 식별값 검증");
