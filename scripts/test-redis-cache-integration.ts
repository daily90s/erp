import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { getRedisClient } from "../src/lib/redis/client";
import { redisCache } from "../src/lib/redis/cache";
import { createRedisCacheKey } from "../src/lib/redis/cache-policy";

/** 통합 테스트 전용 데이터 검증 */
function isTestValue(value: unknown): value is { test: boolean } {
    return (
        typeof value === "object" &&
        value !== null &&
        "test" in value &&
        typeof value.test === "boolean"
    );
}

/**
 * 실제 Redis 연동 테스트
 *
 * 기존 업무 키와 충돌하지 않도록 임의의 테스트 전용 키를 사용합니다.
 * 전체 Redis 데이터 삭제는 수행하지 않습니다.
 */
async function main() {
    const client = await getRedisClient();
    const key = createRedisCacheKey("test", randomUUID());

    try {
        assert.equal((await redisCache.read(key, isTestValue)).status, "MISS");
        assert.equal(await redisCache.write(key, { test: true }, 30), "STORED");
        assert.deepEqual(await redisCache.read(key, isTestValue), {
            status: "HIT",
            value: { test: true },
        });
        console.log("[PASS] 실제 Redis JSON 저장 및 조회");

        const ttl = await client.ttl(key);
        assert.ok(ttl > 0 && ttl <= 30);
        console.log("[PASS] Redis 만료 시간 설정");

        await client.sendCommand(["SET", key, "invalid-json", "EX", "30"]);
        assert.equal((await redisCache.read(key, isTestValue)).status, "INVALID");
        console.log("[PASS] 실제 Redis 손상 데이터 거부");

        assert.equal(await redisCache.remove(key), "DELETED");
        assert.equal((await redisCache.read(key, isTestValue)).status, "MISS");
        console.log("[PASS] 실제 Redis 키 삭제");

        assert.equal(await redisCache.write(key, { test: true }, 1), "STORED");
        await delay(1200);
        assert.equal((await redisCache.read(key, isTestValue)).status, "MISS");
        console.log("[PASS] TTL 자동 만료");

    } finally {
        // 테스트에서 생성한 키만 정리합니다.
        await client.del(key);
    }

    console.log("\n공통 Redis 캐시 통합 테스트 완료");
}

// 독립 스크립트의 연결 및 자동 재연결 타이머가 남지 않도록 종료합니다.
main().then(
    () => process.exit(0),
    (error: unknown) => {
        console.error(error);
        process.exit(1);
    }
);
