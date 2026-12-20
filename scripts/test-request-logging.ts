import assert from "node:assert/strict";
import { getRequestContext, setRequestUserId } from "../src/lib/logging/request-context";
import { withRequestLogging } from "../src/lib/logging/request-logger";
import { logger } from "../src/lib/logging/logger";

/**
 * 요청별 ID 분리, 인증 사용자 정보 유지, 오류 전파 및 응답 보존을 확인합니다.
 * 실제 사용자 정보나 DB는 사용하지 않습니다. 테스트 출력은 운영 요청과 구분되는 test 경로에 기록됩니다.
 */
async function main() {
    // 가상의 요청 기록을 실제 웹 서버 로그와 분리합니다.
    process.env.ERP_LOG_PROCESS = "test";
    const handler = withRequestLogging("GET", "/api/users/[id]", async (id: number) => {
        assert.equal(getRequestContext()?.userId, undefined);
        const requestId = getRequestContext()?.requestId;
        setRequestUserId(id);
        await new Promise((resolve) => setTimeout(resolve, 5));
        assert.equal(getRequestContext()?.requestId, requestId);
        assert.equal(getRequestContext()?.userId, id);
        logger.info("테스트 요청", { module: "TEST", userId: 999 });
        return new Response(requestId, { status: id === 1 ? 200 : 403 });
    });

    const [first, second] = await Promise.all([handler(1), handler(2)]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 403);
    assert.notEqual(await first.text(), await second.text());
    assert.equal(getRequestContext(), undefined);

    const original = new Response("OK");
    const success = withRequestLogging("POST", "/api/users", async () => original);
    assert.equal(await success(), original);

    const error = new Error("test-secret-not-logged");
    const failure = withRequestLogging("PUT", "/api/users/[id]", async () => { throw error; });
    await assert.rejects(failure(), (received) => received === error);
    assert.equal(getRequestContext(), undefined);
    console.log("[PASS] 요청 추적 분리, 사용자 ID, 원본 응답 및 예외 유지");
}
void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
