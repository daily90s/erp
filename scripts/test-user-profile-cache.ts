import assert from "node:assert/strict";

import { createRedisCache } from "../src/lib/redis/cache-service";

import {
    createUserProfileCache,
    getUserProfileCacheKey,
    type UserProfileSummary,
} from "../src/features/auth/user-profile-cache";

/**
 * 사용자 기본 정보 캐시 단위 테스트
 *
 * 실제 Redis 또는 MySQL에 접속하지 않고 캐시 조회 정책,
 * 버전 분리 및 장애 시 DB 조회 동작을 검증합니다.
 */
async function main() {

    const rows = new Map<string, string>();
    const identity = { userId: 6, employeeId: 9 };
    const version = BigInt(15);
    const key = getUserProfileCacheKey(identity, version);

    let reads = 0;
    let writes = 0;
    let dbReads = 0;
    let ttl = 0;
    let failRead = false;
    let failWrite = false;
    let failDb = false;

    let profile: UserProfileSummary | null = {
        ...identity,
        employeeName: "테스트 사원",
        employeeNumber: "EMP009",
        departmentName: "기술팀",
    };

    const cache = createRedisCache(async () => ({
        async get(cacheKey) {
            reads++;
            if (failRead) throw new Error("Redis 조회 실패");
            return rows.get(cacheKey) ?? null;
        },

        async setWithTtl(cacheKey, seconds, value) {
            writes++;
            if (failWrite) throw new Error("Redis 저장 실패");
            ttl = seconds;
            rows.set(cacheKey, value);
        },

        async del(cacheKey) {
            rows.delete(cacheKey);
        },
    }), { cooldownMs: 0 });

    const getProfile = createUserProfileCache(cache, async () => {
        dbReads++;
        if (failDb) throw new Error("DB 조회 실패");
        return profile;
    });

    // 신규 사용자 기본 정보 조회 및 저장
    assert.equal(key, "erp:cache:v1:profile:6:9:15");
    assert.deepEqual(await getProfile(identity, version), profile);
    assert.equal(dbReads, 1);
    assert.equal(writes, 1);
    assert.equal(ttl, 300);
    console.log("[PASS] 캐시 미적중 시 DB 조회 및 5분 TTL 저장");

    // 동일한 버전은 DB를 재조회하지 않습니다.
    assert.deepEqual(await getProfile(identity, version), profile);
    assert.equal(dbReads, 1);
    console.log("[PASS] 캐시 적중 시 DB 조회 생략");

    // 이전 버전의 캐시와 신규 버전의 캐시를 분리합니다.
    profile = { ...profile, departmentName: "시스템팀" };
    assert.deepEqual(await getProfile(identity, BigInt(16)), profile);
    assert.equal(dbReads, 2);
    assert.ok(rows.has(key));
    console.log("[PASS] 데이터 버전 변경 시 기존 캐시 미사용");

    // 캐시에 다른 사용자 정보가 잘못 저장된 경우 DB로 복구합니다.
    rows.set(key, JSON.stringify({ ...profile, userId: 99 }));
    assert.deepEqual(await getProfile(identity, version), profile);
    assert.equal(dbReads, 3);
    rows.set(key, JSON.stringify({ ...profile, employeeId: 99 }));
    assert.deepEqual(await getProfile(identity, version), profile);
    assert.equal(dbReads, 4);
    console.log("[PASS] 사용자 및 사원 식별값 불일치 차단");

    // 손상된 값은 DB 재조회 후 정상 데이터로 복구합니다.
    rows.set(key, JSON.stringify({ ...profile, departmentName: null }));
    assert.deepEqual(await getProfile(identity, version), profile);
    assert.equal(dbReads, 5);
    console.log("[PASS] 손상된 캐시 데이터 복구");

    // 허용되지 않은 추가 필드는 응답에 포함하지 않습니다.
    rows.set(key, JSON.stringify({ ...profile, password_hash: "test" }));
    assert.deepEqual(await getProfile(identity, version), profile);
    assert.equal(dbReads, 5);
    console.log("[PASS] 화면 표시용 필드만 반환");

    // Redis 장애 시 DB 조회를 수행하고 저장은 시도하지 않습니다.
    failRead = true;
    const writesBefore = writes;
    assert.deepEqual(await getProfile(identity, version), profile);
    assert.equal(dbReads, 6);
    assert.equal(writes, writesBefore);
    failRead = false;
    console.log("[PASS] Redis 조회 장애 시 DB 대체 조회");

    // 캐시 저장 실패는 정상적인 DB 응답에 영향을 주지 않습니다.
    failWrite = true;
    assert.deepEqual(await getProfile(identity, BigInt(17)), profile);
    assert.equal(dbReads, 7);
    assert.equal(rows.has(getUserProfileCacheKey(identity, BigInt(17))), false);
    failWrite = false;
    console.log("[PASS] Redis 저장 장애 시 정상 응답 유지");

    // 신뢰할 DB 버전이 없는 경우 캐시를 사용하지 않습니다.
    const readsBefore = reads;
    assert.deepEqual(await getProfile(identity, null), profile);
    assert.equal(reads, readsBefore);
    assert.equal(dbReads, 8);
    console.log("[PASS] 데이터 버전 미확인 시 캐시 우회");

    // 존재하지 않는 데이터는 저장하지 않습니다.
    profile = null;
    assert.equal(await getProfile(identity, BigInt(18)), null);
    assert.equal(rows.has(getUserProfileCacheKey(identity, BigInt(18))), false);
    console.log("[PASS] 사원 정보 없음 처리");

    // DB 장애를 정상적인 빈 응답으로 처리하지 않습니다.
    failDb = true;
    await assert.rejects(getProfile(identity, BigInt(19)), /DB 조회 실패/);
    failDb = false;
    console.log("[PASS] DB 조회 오류 전파");

    // 잘못된 ID 및 버전은 Redis/DB 조회 전에 거부합니다.
    assert.throws(() => getUserProfileCacheKey(identity, BigInt(-1)));
    await assert.rejects(getProfile({ ...identity, userId: 0 }, version));
    console.log("[PASS] 잘못된 식별값 및 버전 거부");

    console.log("\n사용자 기본 정보 캐시 테스트 완료");
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
