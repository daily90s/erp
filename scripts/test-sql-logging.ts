import assert from "node:assert/strict";
import { createSqlComment, parseSqlEvent, logPrismaQuery } from "../src/lib/logging/sql-logger";
import { getRequestContext, runWithRequestContext } from "../src/lib/logging/request-context";
import { withRequestLogging } from "../src/lib/logging/request-logger";
import { bindSqlForDisplay } from "../src/lib/logging/sql-parameters";
import { logger } from "../src/lib/logging/logger";

/** SQL 주석 파싱 및 민감정보 제외를 DB 연결 없이 검증합니다. */
async function main() {
    process.env.ERP_LOG_PROCESS = "test";
    runWithRequestContext("GET", "/api/users", () => {
        const id = getRequestContext()!.requestId;
        const tag = createSqlComment({ query: { type: "single", modelName: "users", action: "findMany" } });
        assert.equal(tag.erp_request_id, id);
        assert.equal(createSqlComment({ query: { type: "compacted", modelName: "users", action: "findMany" } }).erp_request_id, undefined);
        const suffix = `/*erp_action='findMany',erp_model='users',erp_request_id='${id}'*/`;
        const query = `SELECT \`users\`.\`user_id\` FROM \`users\` WHERE \`user_id\` = ? ${suffix}`;
        const parsed = parseSqlEvent(query);
        assert.equal(parsed.requestId, id);
        assert.ok(parsed.sql?.includes("\n"));
        assert.ok(parsed.sql?.includes("?"));
        assert.equal(parseSqlEvent(`SELECT 'secret' ${suffix}`).sql, undefined);
        assert.equal(parseSqlEvent("SELECT 'raw-secret'").sql, undefined);
        const bound = parseSqlEvent(query, "[6]");
        assert.ok(bound.sql?.includes("= 6"));
        assert.ok(bound.sqlTemplate?.includes("?"));
        assert.deepEqual(bound.parameters, [6]);
        logPrismaQuery({ query, duration: 2.31, params: "[6]" });

        const update = bindSqlForDisplay(
            "UPDATE `users` SET `password_hash` = ?, `is_active` = ? WHERE `user_id` = ?",
            JSON.stringify(["sensitive-hash", true, 6])
        );
        assert.deepEqual(update?.parameters, ["[MASKED]", true, 6]);
        assert.ok(!update?.sql.includes("sensitive-hash"));

        const insert = bindSqlForDisplay(
            "INSERT INTO `users` (`employee_id`,`login_id`,`password_hash`) VALUES (?, ?, ?), (?, ?, ?)",
            JSON.stringify([8, "secret-user", "secret-hash", 9, "other-user", "other-hash"])
        );
        assert.deepEqual(insert?.parameters, [8, "[MASKED]", "[MASKED]", 9, "[MASKED]", "[MASKED]"]);

        const list = bindSqlForDisplay(
            "SELECT `user_id` FROM `users` WHERE `user_id` IN (?, ?) LIMIT ? OFFSET ?",
            "[6,7,10,0]"
        );
        assert.deepEqual(list?.parameters, [6, 7, 10, 0]);
        const sensitive = bindSqlForDisplay(
            "SELECT `user_id` FROM `users` WHERE `mobile_no` = ? AND `user_id` = ? AND `use_yn` = ?",
            JSON.stringify([123456789, "injection' OR 1=1", "Y"])
        );
        assert.deepEqual(sensitive?.parameters, ["[MASKED]", "[MASKED]", "Y"]);
        assert.equal(bindSqlForDisplay("SELECT ?", "[1,2]"), undefined);
        assert.equal(bindSqlForDisplay("SELECT ?", "invalid"), undefined);
        assert.equal(parseSqlEvent("SELECT 'raw-secret'", '[6]').parameters, undefined);
    });
    const response = await withRequestLogging("GET", "/api/users", async () => new Response("OK"))();
    assert.ok(response.headers.get("X-Request-ID"));
    logger.fatal("테스트 운영 불가 오류", new Error("secret"), { module: "TEST" });
    console.log("[PASS] SQL 바인딩, 민감정보 마스킹, 요청 추적, 원문 제한, 응답 헤더 및 FATAL");
}
void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
