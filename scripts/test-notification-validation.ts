import assert from "node:assert/strict";
import { isNotificationTargetPath } from "../src/features/notifications/policy";
import { normalizeNotificationInput, validateNotificationQuery, validateNotificationReadInput } from "../src/features/notifications/validation";

const base = {
    notificationType: "SYSTEM",
    title: " 테스트 제목 ",
    message: " 테스트 메시지 ",
    userIds: [1, 2, 2],
};

/** DB 및 Redis 연결 없이 입력 정책을 검증한다. */
assert.deepEqual(normalizeNotificationInput(base).userIds, [1, 2]);
assert.equal(normalizeNotificationInput(base).title, "테스트 제목");
assert.throws(() => normalizeNotificationInput({ ...base, userIds: [0] }));
assert.throws(() => normalizeNotificationInput({ ...base, title: " " }));
assert.throws(() => normalizeNotificationInput({ ...base, message: "x".repeat(5001) }));
assert.throws(() => normalizeNotificationInput({ ...base, sourceId: 1 }));
assert.throws(() => normalizeNotificationInput({ ...base, targetPath: "//external.example" }));
assert.throws(() => normalizeNotificationInput({ ...base, targetPath: "/%2fexternal.example" }));
assert.throws(() => normalizeNotificationInput({ ...base, notificationType: "system" }));
// 업무에 정의되지 않은 알림 유형은 등록할 수 없어야 한다.
assert.throws(() => normalizeNotificationInput({
    ...base,
    notificationType: "UNKNOWN",
}));
assert.equal(isNotificationTargetPath("/schedules"), true);
assert.equal(isNotificationTargetPath("/../login"), false);
assert.equal(isNotificationTargetPath("https://example.com"), false);
console.log("[PASS] 알림 등록 및 업무 경로 검증");

assert.deepEqual(validateNotificationQuery(new URLSearchParams("cursor=12&limit=20")), { cursor: 12, limit: 20 });
assert.throws(() => validateNotificationQuery(new URLSearchParams("limit=51")));
assert.throws(() => validateNotificationQuery(new URLSearchParams("cursor=0")));
assert.throws(() => validateNotificationQuery(new URLSearchParams("cursor=abc")));
console.log("[PASS] 페이지네이션 조건 검증");

assert.deepEqual(validateNotificationReadInput({ action: "ALL" }), { action: "ALL" });
assert.deepEqual(validateNotificationReadInput({ action: "ONE", notificationId: 12 }), { action: "ONE", notificationId: 12 });
assert.throws(() => validateNotificationReadInput({ action: "ONE", notificationId: -1 }));
assert.throws(() => validateNotificationReadInput({ action: "ALL", userId: 2 }));
assert.throws(() => validateNotificationReadInput({ action: "ONE", notificationId: 1, userId: 2 }));
console.log("[PASS] 읽음 요청 및 사용자 ID 위조 거부");
