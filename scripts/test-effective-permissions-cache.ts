import assert from "node:assert/strict";

import { createRedisCache } from "../src/lib/redis/cache-service";

import {
    createEffectivePermissionsCache,
    getEffectivePermissionsCacheKey,
} from "../src/features/permissions/effective/cache-service";

import type {
    EffectivePermissions,
} from "../src/features/permissions/effective/service";

/** 기존 권한 응답과 동일한 테스트 데이터 생성 */
function createPermissions(): EffectivePermissions {
    return {
        canAccessSystemManagement: true,
        roles: ["USER"],
        menus: ["DASHBOARD", "SCHEDULE"],
        permissions: ["DASHBOARD_READ", "SCHEDULE_ACCESS"],
        basicReadPermissions: ["HR_EMPLOYEE_READ_BASIC"],
        sidebarMenus: [
            {
                menuId: 1,
                menuCode: "DASHBOARD",
                menuName: "홈",
                menuPath: "/",
                menuIcon: "House",
                sortOrder: 0,
                children: [],
            },
            {
                menuId: 2,
                menuCode: "WORK",
                menuName: "업무",
                menuPath: null,
                menuIcon: null,
                sortOrder: 1,
                children: [
                    {
                        menuId: 3,
                        menuCode: "SCHEDULE",
                        menuName: "일정 관리",
                        menuPath: "/schedules",
                        menuIcon: "CalendarDays",
                        sortOrder: 0,
                        children: [],
                    },
                ],
            },
        ],
    };
}

/** Redis와 MySQL 없이 유효 권한 캐시 정책을 검증합니다. */
async function main() {
    const rows = new Map<string, string>();

    const userId = 6;
    const version = BigInt(15);
    const key = getEffectivePermissionsCacheKey(userId, version);

    let permissions = createPermissions();
    let reads = 0;
    let writes = 0;
    let dbReads = 0;
    let ttl = 0;
    let failRead = false;
    let failWrite = false;
    let failDb = false;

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

    const getPermissions = createEffectivePermissionsCache(
        cache,
        async () => {
            dbReads++;
            if (failDb) throw new Error("DB 조회 실패");
            return permissions;
        }
    );

    // 기본 조회 권한과 시스템 관리 권한을 포함한 전체 데이터 보존
    assert.equal(key, "erp:cache:v1:permissions:6:15");
    assert.deepEqual(await getPermissions(userId, version), permissions);
    assert.equal(ttl, 300);
    assert.equal(dbReads, 1);
    const original = rows.get(key);
    assert.ok(original);
    assert.deepEqual(await getPermissions(userId, version), permissions);
    assert.equal(dbReads, 1);
    console.log("[PASS] 유효 권한 전체 저장, TTL 및 캐시 적중");

    // 사용자별 격리
    await getPermissions(7, version);
    assert.equal(dbReads, 2);
    assert.ok(rows.has(getEffectivePermissionsCacheKey(7, version)));
    console.log("[PASS] 사용자별 캐시 분리");

    // 권한 회수 후 기존 키를 재사용하지 않습니다.
    permissions = {
        ...permissions,
        permissions: ["DASHBOARD_READ"],
    };
    assert.deepEqual(await getPermissions(userId, BigInt(16)), permissions);
    assert.equal(dbReads, 3);
    assert.ok(rows.has(key));
    console.log("[PASS] 권한 버전 변경 후 이전 권한 미사용");

    // 사용자 ID, 버전, 값 구조가 잘못 저장되면 원본 DB를 조회합니다.
    for (const invalid of [
        { userId: 7, version: "15", permissions },
        { userId, version: "14", permissions },
        { userId, version: "15", permissions: { ...permissions, basicReadPermissions: null } },
        { userId, version: "15", permissions: { ...permissions, canAccessSystemManagement: "true" } },
        { userId, version: "15", permissions: { ...permissions, permissions: ["DASHBOARD_READ", 123] } },
        { userId, version: "15", permissions: { ...permissions, sidebarMenus: [] } },
        { userId, version: "15", permissions: { ...permissions, sidebarMenus: [
            { ...permissions.sidebarMenus[0], children: [permissions.sidebarMenus[0]] },
        ] } },
    ]) {
        const before: number = dbReads;
        rows.set(key, JSON.stringify(invalid));
        assert.deepEqual(await getPermissions(userId, version), permissions);
        assert.equal(dbReads, before + 1);
    }
    console.log("[PASS] 잘못된 사용자, 버전, 권한 및 메뉴 계층 거부");

    // 정상적인 무권한 결과도 캐시할 수 있어야 합니다.
    permissions = {
        canAccessSystemManagement: false,
        roles: [],
        menus: [],
        permissions: [],
        basicReadPermissions: [],
        sidebarMenus: [],
    };
    await getPermissions(userId, BigInt(17));
    const emptyBefore = dbReads;
    assert.deepEqual(await getPermissions(userId, BigInt(17)), permissions);
    assert.equal(dbReads, emptyBefore);
    console.log("[PASS] 권한이 없는 사용자 결과 저장");

    // Redis 조회 실패 시 DB를 사용하며 캐시 저장은 생략합니다.
    failRead = true;
    const writesBefore = writes;
    assert.deepEqual(await getPermissions(userId, version), permissions);
    assert.equal(writes, writesBefore);
    failRead = false;
    console.log("[PASS] Redis 조회 장애 시 DB 권한 계산");

    // Redis 저장 실패 시에도 현재 DB 조회 결과를 반환합니다.
    failWrite = true;
    assert.deepEqual(await getPermissions(userId, BigInt(18)), permissions);
    failWrite = false;
    console.log("[PASS] Redis 저장 장애 시 DB 결과 유지");

    // 권한 버전을 DB에서 확인하지 못한 경우 캐시를 우회합니다.
    const readsBefore = reads;
    assert.deepEqual(await getPermissions(userId, null), permissions);
    assert.equal(reads, readsBefore);
    console.log("[PASS] 권한 버전 미확인 시 캐시 미사용");

    // DB 오류 시 이전 권한을 대신 반환하지 않습니다.
    failDb = true;
    await assert.rejects(getPermissions(userId, BigInt(19)), /DB 조회 실패/);
    failDb = false;
    console.log("[PASS] DB 조회 오류 전파");

    // 오래 걸리는 이전 버전의 조회가 새 버전의 키를 덮어쓰지 않습니다.
    let finishOld!: (value: EffectivePermissions) => void;
    let started!: () => void;
    const oldStarted = new Promise<void>((resolve) => { started = resolve; });
    const oldData = new Promise<EffectivePermissions>((resolve) => {
        finishOld = resolve;
    });
    const oldLookup = createEffectivePermissionsCache(cache, () => {
        started();
        return oldData;
    });
    const pending = oldLookup(userId, BigInt(20));
    await oldStarted;
    await getPermissions(userId, BigInt(21));
    finishOld(createPermissions());
    await pending;
    assert.deepEqual(await getPermissions(userId, BigInt(21)), permissions);
    console.log("[PASS] 이전 버전의 지연 저장과 신규 버전 분리");

    assert.throws(() => getEffectivePermissionsCacheKey(userId, BigInt(-1)));
    await assert.rejects(getPermissions(0, version));
    console.log("[PASS] 잘못된 사용자 ID 및 버전 거부");

    console.log("\n유효 권한 캐시 테스트 완료");
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
