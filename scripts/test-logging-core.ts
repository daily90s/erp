import assert from "node:assert/strict";
import { getLoggingConfig } from "../src/lib/logging/config";
import { sanitizeMetadata, sanitizeError } from "../src/lib/logging/sanitizer";
import { categoryFilter } from "../src/lib/logging/format";

// 이 테스트는 파일이나 DB 연결을 생성하지 않습니다.
const input = {
    userId: 6,
    module: "AUTH",
    requestId: "req-001",
    operation: "login",
    password: "secret",
    headers: { authorization: "Bearer secret" },
};

assert.deepEqual(sanitizeMetadata(input), {
    requestId: "req-001", module: "AUTH", operation: "login", userId: 6,
});
assert.deepEqual(sanitizeMetadata({ module: "a\nb", userId: NaN }), {});
assert.equal(JSON.stringify(sanitizeError(new Error("secret-password"))).includes("secret-password"), false);
assert.equal(categoryFilter("error").transform({ level: "info", message: "test", category: "application" }), false);
assert.ok(categoryFilter("application").transform({ level: "info", message: "test", category: "application" }));

process.env.ERP_LOG_MAX_SIZE_MB = "-1";
process.env.ERP_LOG_RETENTION_DAYS = "0";
assert.equal(getLoggingConfig().maxSize, "10m");
assert.equal(getLoggingConfig().retention.application, 30);
console.log("[PASS] 로깅 설정, 메타데이터 제한, 오류 메시지 제외 및 분류 필터");
