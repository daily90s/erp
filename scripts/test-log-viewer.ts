import assert from "node:assert/strict";

import {
    mkdtemp,
    mkdir,
    writeFile,
    rm,
    symlink,
} from "node:fs/promises";

import os from "node:os";
import path from "node:path";

import {
    gzipSync,
} from "node:zlib";

import {
    readSystemLogs,
} from "../src/features/logging/service";

import {
    LOG_VIEWER_LIMITS,
} from "../src/features/logging/policy";

import {
    getLogDateRange,
    validateLogQuery,
} from "../src/features/logging/validation";

/** 테스트용 JSON Lines 기록 생성 */
function line(
    timestamp: string,
    category: string,
    extra: Record<string, unknown> = {}
): string {
    return JSON.stringify({
        timestamp,
        category,
        level: "info",
        message: "로그 조회 테스트",
        module: "TEST",
        ...extra,
    }) + "\n";
}

/**
 * 실제 DB 또는 Redis 연결 없이
 * 파일 조회, 날짜 경계, 보안 필터 및 페이지 이동을 검증합니다.
 */
async function main(): Promise<void> {
    const date = "2026-12-20";

    const range = getLogDateRange(date);

    assert.equal(range.start, "2026-12-19T15:00:00.000Z");
    assert.equal(range.end, "2026-12-20T15:00:00.000Z");

    for (const query of [
        "date=2026-02-30",
        "process=../../private",
        "category=../error",
        "level=unknown",
        "limit=51",
        "date=2026-12-20&date=2026-12-21",
        "filename=.env",
        "requestId=bad",
        "cursor=bad",
    ]) {
        assert.throws(
            () => validateLogQuery(
                new URLSearchParams(query)
            )
        );
    }

    console.info("[PASS] KST 날짜 범위 및 조회 파라미터 검증");

    const root = await mkdtemp(
        path.join(os.tmpdir(), "erp-log-viewer-")
    );

    const requestId = "12345678-1234-1234-1234-123456789abc";
    const secret = "PRIVATE_VALUE";

    try {
        const app = path.join(root, "web", "application");
        const sql = path.join(root, "web", "sql");
        const worker = path.join(root, "worker", "error");

        await mkdir(app, { recursive: true });
        await mkdir(sql, { recursive: true });
        await mkdir(worker, { recursive: true });

        // KST 하루의 앞쪽 UTC 날짜 및 정상적인 압축 파일
        const archived = line(
            "2026-12-19T14:59:59.999Z",
            "application"
        ) + line(
            "2026-12-19T15:00:00.000Z",
            "application",
            { requestId }
        );

        await writeFile(
            path.join(app, "application-2026-12-19.jsonl.1.gz"),
            gzipSync(archived)
        );

        // 두 파일이 동시에 남는 회전 중 중복을 방지합니다.
        await writeFile(
            path.join(app, "application-2026-12-19.jsonl.1"),
            archived
        );

        await writeFile(
            path.join(app, "application-2026-12-20.jsonl"),
            line(
                "2026-12-20T01:00:00.000Z",
                "application",
                {
                    requestId,
                    operation: "getUsers",
                    password: secret,
                    cookie: secret,
                }
            ) + line(
                "2026-12-20T15:00:00.000Z",
                "application"
            ) + "{"
        );

        await writeFile(
            path.join(sql, "sql-2026-12-20.jsonl"),
            line(
                "2026-12-20T01:00:00.000Z",
                "sql",
                {
                    requestId,
                    sqlTemplate: "SELECT * FROM `users` WHERE `password` = ?",
                    parameters: [secret],
                    sql: secret,
                }
            )
        );

        await writeFile(
            path.join(worker, "error-2026-12-20.jsonl.gz"),
            gzipSync(
                line(
                    "2026-12-20T02:00:00.000Z",
                    "error",
                    {
                        level: "fatal",
                        errorType: "Error",
                        stackFrames: ["at main (worker.ts:1:1)"],
                    }
                )
            )
        );

        // 설정된 로그 루트라도 임의 파일명은 조회 대상에서 제외합니다.
        await writeFile(
            path.join(app, ".env"),
            secret
        );

        // 지원하는 운영체제에서는 심볼릭 링크 파일 접근을 검사합니다.
        try {
            await symlink(
                path.join(app, ".env"),
                path.join(app, "application-2026-12-20.jsonl.2")
            );
        } catch {
            // Windows 권한에 따라 링크를 생성할 수 없을 수 있습니다.
        }

        const query = validateLogQuery(
            new URLSearchParams({
                date,
                limit: "2",
            })
        );

        const first = await readSystemLogs(
            query,
            root
        );

        assert.equal(first.items.length, 2);
        assert.equal(first.items[0].level, "fatal");
        assert.ok(first.nextCursor);
        assert.equal(first.partial, true);

        const second = await readSystemLogs(
            validateLogQuery(
                new URLSearchParams({
                    date,
                    limit: "2",
                    cursor: first.nextCursor,
                })
            ),
            root
        );

        assert.equal(second.items.length, 2);
        assert.equal(second.hasMore, false);

        const all = [...first.items, ...second.items];

        assert.equal(
            new Set(all.map(item => item.id)).size,
            4
        );

        assert.ok(
            !JSON.stringify(all).includes(secret)
        );

        const filtered = await readSystemLogs(
            validateLogQuery(
                new URLSearchParams({
                    date,
                    requestId,
                    process: "web",
                })
            ),
            root
        );

        assert.equal(filtered.items.length, 3);

        const sqlItem = filtered.items.find(
            item => item.category === "sql"
        );

        assert.deepEqual(
            sqlItem?.parameters,
            ["[MASKED]"]
        );

        assert.ok(sqlItem?.sql?.includes("[MASKED]"));

        const errors = await readSystemLogs(
            validateLogQuery(
                new URLSearchParams({
                    date,
                    level: "fatal",
                    category: "error",
                })
            ),
            root
        );

        assert.equal(errors.items.length, 1);

        const keywordResult = await readSystemLogs(
            validateLogQuery(
                new URLSearchParams({
                    date,
                    keyword: "getUsers",
                })
            ),
            root
        );

        assert.equal(keywordResult.items.length, 1);

        // 압축 파일이 해제 제한을 초과해도 다음 정상 로그는 조회합니다.
        await writeFile(
            path.join(worker, "error-2026-12-20.jsonl.2.gz"),
            gzipSync(
                Buffer.alloc(LOG_VIEWER_LIMITS.MAX_FILE_BYTES + 1)
            )
        );

        const bounded = await readSystemLogs(
            validateLogQuery(
                new URLSearchParams({
                    date,
                    process: "worker",
                    category: "error",
                })
            ),
            root
        );

        assert.equal(bounded.partial, true);
        assert.equal(bounded.items.length, 1);

        console.info("[PASS] JSONL/gzip, 날짜 경계, 순환 중 중복 방지");
        console.info("[PASS] 동시간 기록 커서, 요청 ID 및 레벨 검색");
        console.info("[PASS] SQL 재마스킹, 임의 파일 차단, 일부 기록 표시");
        console.info("[PASS] 압축 해제 용량 제한 및 정상 파일 계속 조회");
    } finally {
        await rm(
            root,
            {
                recursive: true,
                force: true,
            }
        );
    }
}

void main().catch(error => {
    console.error(error);

    process.exitCode = 1;
});
