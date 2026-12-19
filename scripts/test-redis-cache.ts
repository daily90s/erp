import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import {
    createRedisCacheKey,
    isRedisCacheTtl,
    REDIS_CACHE_SETTINGS,
} from "../src/lib/redis/cache-policy";

import {
    createRedisCache,
    type RedisCacheClient,
} from "../src/lib/redis/cache-service";

/** 테스트용 캐시 값과 실행 시점의 데이터 검증 */
interface TestValue {
    userId: number;
}

function isTestValue(value: unknown): value is TestValue {
    return (
        typeof value === "object" &&
        value !== null &&
        "userId" in value &&
        typeof value.userId === "number" &&
        Number.isSafeInteger(value.userId) &&
        value.userId > 0
    );
}

/**
 * Redis 없이 공통 캐시 정책을 검증하기 위한 메모리 구현
 *
 * 실제 만료 시간과 네트워크 연결은 통합 테스트에서 별도 검증합니다.
 */
async function main() {
    const rows = new Map<string, string>();
    let lastTtl = 0;
    let connections = 0;
    let failed = false;

    const client: RedisCacheClient = {
        async get(key) {
            if (failed) throw new Error("Redis 장애");
            return rows.get(key) ?? null;
        },

        async setWithTtl(key, seconds, value) {
            if (failed) throw new Error("Redis 장애");
            lastTtl = seconds;
            rows.set(key, value);
        },

        async del(key) {
            if (failed) throw new Error("Redis 장애");
            rows.delete(key);
        },
    };

    const cache = createRedisCache(async () => {
        connections++;
        return client;
    }, { timeoutMs: 30, cooldownMs: 40 });

    const key = createRedisCacheKey("profile", 6);

    // 캐시 키 충돌 및 만료 시간 누락 방지
    assert.equal(key, "erp:cache:v1:profile:6");
    assert.throws(() => createRedisCacheKey("profile:*"));
    assert.throws(() => createRedisCacheKey());
    assert.throws(() => createRedisCacheKey("a".repeat(201)));
    assert.equal(isRedisCacheTtl(300), true);
    assert.equal(isRedisCacheTtl(0), false);
    assert.equal(isRedisCacheTtl(1.5), false);
    assert.equal(isRedisCacheTtl(3601), false);
    await assert.rejects(cache.read("unrelated:key", isTestValue));
    await assert.rejects(cache.write(key, {}, 0));
    console.log("[PASS] 공통 캐시 키 및 TTL 검증");

    // JSON 값 저장 및 조회
    assert.deepEqual(await cache.read(key, isTestValue), { status: "MISS" });
    assert.equal(await cache.write(key, { userId: 6 }, 300), "STORED");
    assert.equal(lastTtl, 300);
    assert.deepEqual(await cache.read(key, isTestValue), {
        status: "HIT",
        value: { userId: 6 },
    });
    console.log("[PASS] 캐시 저장 및 조회, TTL 전달");

    // 손상 데이터는 HIT로 처리하지 않습니다.
    rows.set(key, "{");
    assert.equal((await cache.read(key, isTestValue)).status, "INVALID");
    rows.set(key, '{"userId":"6"}');
    assert.equal((await cache.read(key, isTestValue)).status, "INVALID");
    rows.set(key, "a".repeat(REDIS_CACHE_SETTINGS.MAX_VALUE_BYTES + 1));
    assert.equal((await cache.read(key, isTestValue)).status, "INVALID");

    const circular: { self?: unknown } = {};
    circular.self = circular;
    assert.equal(await cache.write(key, circular, 300), "INVALID");
    assert.equal(await cache.write(key, undefined, 300), "INVALID");
    assert.equal(
        await cache.write(key, "a".repeat(REDIS_CACHE_SETTINGS.MAX_VALUE_BYTES), 300),
        "INVALID"
    );
    console.log("[PASS] 손상 데이터 및 직렬화 불가/과대 데이터 거부");

    // 키가 없는 경우에도 삭제 요청은 정상 처리됩니다.
    assert.equal(await cache.remove(key), "DELETED");
    assert.equal(await cache.remove(key), "DELETED");
    assert.equal((await cache.read(key, isTestValue)).status, "MISS");
    console.log("[PASS] 특정 키 삭제 및 중복 삭제");

    // 장애 발생 시 호출을 건너뛰고 일정 시간 경과 후 복구합니다.
    failed = true;
    assert.equal((await cache.read(key, isTestValue)).status, "UNAVAILABLE");
    const before = connections;
    assert.equal(await cache.write(key, { userId: 6 }, 300), "UNAVAILABLE");
    assert.equal(await cache.remove(key), "UNAVAILABLE");
    assert.equal(connections, before);

    failed = false;
    await delay(60);
    assert.equal(await cache.write(key, { userId: 6 }, 300), "STORED");
    console.log("[PASS] Redis 장애, 재시도 제한 및 복구");

    // 쓰기 및 삭제 명령 자체의 오류를 별도로 확인합니다.
    failed = true;
    const noCooldown = createRedisCache(async () => client, { cooldownMs: 0 });
    assert.equal(await noCooldown.write(key, { userId: 6 }, 300), "UNAVAILABLE");
    assert.equal(await noCooldown.remove(key), "UNAVAILABLE");
    failed = false;
    console.log("[PASS] 저장 및 삭제 실패 처리");

    // 연결 대기 시간 초과 후 뒤늦게 연결돼도 명령을 실행하지 않습니다.
    let commandStarted = false;
    let resolveConnection!: (value: RedisCacheClient) => void;
    const connection = new Promise<RedisCacheClient>((resolve) => {
        resolveConnection = resolve;
    });
    const slowConnection = createRedisCache(() => connection, { timeoutMs: 10 });
    assert.equal((await slowConnection.read(key, isTestValue)).status, "UNAVAILABLE");

    resolveConnection({
        ...client,
        async get() {
            commandStarted = true;
            return null;
        },
    });
    await delay(0);
    assert.equal(commandStarted, false);
    console.log("[PASS] 연결 대기 시간 초과 후 명령 실행 방지");

    // 이미 전송된 명령의 늦은 응답은 호출 결과를 바꾸지 않습니다.
    let resolveCommand!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
        resolveCommand = resolve;
    });
    const slowCommand = createRedisCache(async () => ({
        ...client,
        get: () => pending,
    }), { timeoutMs: 10 });

    const result = await slowCommand.read(key, isTestValue);
    assert.equal(result.status, "UNAVAILABLE");
    resolveCommand('{"userId":6}');
    await delay(0);
    assert.equal(result.status, "UNAVAILABLE");
    console.log("[PASS] 명령 응답 대기 시간 초과");

    console.log("\n공통 Redis 캐시 단위 테스트 완료");
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
