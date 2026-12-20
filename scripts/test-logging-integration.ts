import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getRequestContext, setRequestUserId } from "../src/lib/logging/request-context";
import { logger, flushLogging } from "../src/lib/logging/logger";
import { withRequestLogging } from "../src/lib/logging/request-logger";
import { withServiceLogging } from "../src/lib/logging/service-logger";
import { logInfrastructure } from "../src/lib/logging/infrastructure-logger";

/** MySQL, Redis 접속 없이 실제 파일 로깅과 요청 격리를 검증합니다. */
async function main() {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "erp-logging-integration-"));
    process.env.ERP_LOG_DIR = directory;
    process.env.ERP_LOG_PROCESS = "test";
    process.env.ERP_LOG_LEVEL = "debug";

    const secret = "TEST_SECRET_DO_NOT_LOG";
    const serviceError = new Error(secret);
    const service = withServiceLogging("TEST", "load", async (id: number) => {
        await new Promise<void>((resolve) => setTimeout(resolve, id === 1 ? 10 : 1));
        assert.equal(getRequestContext()?.userId, id);
        return id;
    });
    const fail = withServiceLogging("TEST", "fail", async () => {
        throw serviceError;
    });

    const handler = withRequestLogging("GET", "/api/test/[id]", async (id: number) => {
        setRequestUserId(id);
        assert.equal(await service(id), id);
        if (id === 1) {
            // 하나의 프로세스 공용 장애는 사용자별 요청 데이터 없이 한 번만 남깁니다.
            logInfrastructure("TEST:redis", "error", "Redis 테스트 장애", { module: "REDIS" }, serviceError);
            logInfrastructure("TEST:redis", "error", "Redis 테스트 장애", { module: "REDIS" }, serviceError);
            await assert.rejects(fail(), (error: unknown) => error === serviceError);
            logger.error("API 테스트 실패", serviceError, { module: "TEST" });
            return new Response(secret, { status: 500 });
        }
        return new Response("OK", { status: 200 });
    });

    try {
        const [first, second] = await Promise.all([handler(1), handler(2)]);
        const firstId = first.headers.get("X-Request-ID");
        const secondId = second.headers.get("X-Request-ID");
        assert.ok(firstId && secondId && firstId !== secondId);
        assert.equal(first.status, 500);
        assert.equal(await first.text(), secret);
        assert.equal(second.status, 200);
        assert.equal(await second.text(), "OK");
        assert.equal(getRequestContext(), undefined);
        console.info("[PASS] 요청 ID, 동시 요청 격리, 서비스 결과 및 오류 재전달");

        await flushLogging();
        const logs: Record<string, unknown>[] = [];
        for (const category of ["application", "access", "error", "sql"]) {
            const dir = path.join(directory, "test", category);
            for (const name of await fs.readdir(dir)) {
                if (!name.endsWith(".jsonl")) continue;
                const content = await fs.readFile(path.join(dir, name), "utf8");
                assert.ok(!content.includes(secret), "민감한 값이 로그 파일에 남았습니다.");
                for (const line of content.split("\n").filter(Boolean)) {
                    logs.push(JSON.parse(line));
                }
            }
        }
        const access = logs.filter((entry) => entry.category === "access");
        assert.equal(access.length, 2);
        assert.ok(access.some((entry) => entry.requestId === firstId && entry.status === 500 && entry.userId === 1));
        assert.ok(access.some((entry) => entry.requestId === secondId && entry.status === 200 && entry.userId === 2));
        const traces = logs.filter((entry) => entry.operation === "load");
        assert.equal(traces.length, 4);
        assert.ok(traces.every((entry) => entry.requestId === (entry.userId === 1 ? firstId : secondId)));
        const infra = logs.filter((entry) => entry.module === "REDIS");
        assert.equal(infra.length, 1);
        assert.equal(infra[0].requestId, undefined);
        assert.equal(infra[0].userId, undefined);
        assert.equal(logs.filter((entry) => entry.message === "API 테스트 실패").length, 1);
        console.info("[PASS] JSONL 실제 기록, 요청 추적 일치, 인프라 중복 제한 및 민감정보 제외");
    } finally {
        await flushLogging();
        await fs.rm(directory, { recursive: true, force: true });
    }
}

void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
