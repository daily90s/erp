import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";

import { createRedisCache } from "../src/lib/redis/cache-service";
import { createRedisCacheKey } from "../src/lib/redis/cache-policy";

import {
    createUserProfileCache,
    getUserProfileCacheKey,
    type UserProfileSummary,
} from "../src/features/auth/user-profile-cache";

import {
    createEffectivePermissionsCache,
    getEffectivePermissionsCacheKey,
} from "../src/features/permissions/effective/cache-service";

import type {
    EffectivePermissions,
} from "../src/features/permissions/effective/service";

/**
 * 장애 및 복구 테스트 실행 환경
 *
 * 기본 실행은 메모리 Redis 모형을 사용합니다.
 * --live 옵션은 개발용 실제 Redis에만 연결합니다.
 * 두 경우 모두 MySQL 대신 테스트용 DB 조회 함수를 사용합니다.
 */
interface RecoveryEnvironment {
    cache: ReturnType<typeof createRedisCache>;
    disconnect: () => Promise<void>;
    reconnect: () => Promise<void>;
    close: () => void;
}

/** 모의 Redis 장애 환경 (원래 저장 값은 복구 후에도 유지) */
function createSimulatedEnvironment(): RecoveryEnvironment {

    const rows = new Map<string, string>();
    let available = true;

    const cache = createRedisCache(async () => {
        if (!available) {
            throw new Error("모의 Redis 연결 장애");
        }

        return {
            async get(key) {
                return rows.get(key) ?? null;
            },
            async setWithTtl(key, _seconds, value) {
                rows.set(key, value);
            },
            async del(key) {
                rows.delete(key);
            },
        };
    }, {
        // 기본 장애 재시도 간격은 STEP 3에서 검증합니다.
        // 이 테스트에서는 모의 복구를 즉시 확인합니다.
        cooldownMs: 0,
    });

    return {
        cache,
        async disconnect() {
            available = false;
        },
        async reconnect() {
            available = true;
        },
        close() {
            rows.clear();
        },
    };
}

/**
 * 실제 Redis 테스트 환경
 *
 * 테스트 중 서비스 중단 및 재시작은 개발자가 직접 수행합니다.
 * 스크립트는 서버 중단이나 전체 키 삭제 명령을 실행하지 않습니다.
 */
async function createLiveEnvironment(): Promise<RecoveryEnvironment> {

    const { getRedisClient } = await import("../src/lib/redis/client");
    const { redisCache } = await import("../src/lib/redis/cache");

    // 테스트 시작 전 기존 Redis 연결이 정상인지 확인합니다.
    await getRedisClient();

    const terminal = createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    return {
        cache: redisCache,
        async disconnect() {
            await terminal.question(
                "\n[대기] 별도 터미널에서 개발용 Redis를 중단한 뒤 Enter를 눌러 주세요.\n"
            );
        },
        async reconnect() {
            await terminal.question(
                "\n[대기] Redis를 다시 시작한 뒤 Enter를 눌러 주세요.\n"
            );
        },
        close() {
            terminal.close();
        },
    };
}

/** 연결 확인에 사용하는 임의 키의 값 검증 함수 */
function isProbeValue(value: unknown): value is string {
    return typeof value === "string";
}

/**
 * 실제 캐시 명령으로 장애 또는 복구 상태를 확인합니다.
 *
 * Redis 프로세스 시작 직후에도 클라이언트 재연결 대기 및
 * 공통 캐시 재시도 제한이 남아 있을 수 있으므로 일정 시간 기다립니다.
 */
async function waitForCache(
    cache: RecoveryEnvironment["cache"],
    key: string,
    available: boolean,
    timeoutMs: number
): Promise<void> {

    const deadline = Date.now() + timeoutMs;

    do {
        const result = await cache.read(key, isProbeValue);

        if (
            (available && result.status === "MISS") ||
            (!available && result.status === "UNAVAILABLE")
        ) {
            return;
        }

        await delay(1000);
    } while (Date.now() < deadline);

    throw new Error(
        available
            ? "제한 시간 내 Redis 캐시 복구를 확인하지 못했습니다."
            : "Redis 연결 중단을 확인하지 못했습니다."
    );
}

/**
 * 사용자 및 권한 캐시 장애 복구 통합 테스트
 *
 * 실제 업무 사용자 ID와 충돌하지 않도록 MySQL INT 범위를 벗어난
 * 임의의 테스트 식별값을 사용합니다. 실제 업무 DB는 접근하지 않습니다.
 */
async function main() {

    const live = process.argv.includes("--live");
    const env = live
        ? await createLiveEnvironment()
        : createSimulatedEnvironment();

    const { cache } = env;

    const identity = {
        userId: randomInt(2 ** 40, 2 ** 41),
        employeeId: randomInt(2 ** 40, 2 ** 41),
    };

    const oldVersion = BigInt(1);
    const newVersion = BigInt(2);

    const oldProfile: UserProfileSummary = {
        ...identity,
        employeeName: "캐시 테스트",
        employeeNumber: "CACHE-TEST",
        departmentName: "변경 전 부서",
    };

    const oldPermissions: EffectivePermissions = {
        canAccessSystemManagement: false,
        roles: ["USER"],
        menus: ["DASHBOARD", "SCHEDULE"],
        permissions: ["DASHBOARD_READ", "SCHEDULE_ACCESS"],
        basicReadPermissions: ["DASHBOARD_READ"],
        sidebarMenus: [
            {
                menuId: 1,
                menuCode: "DASHBOARD",
                menuName: "홈",
                menuPath: "/",
                menuIcon: "House",
                sortOrder: 1,
                children: [],
            },
            {
                menuId: 2,
                menuCode: "SCHEDULE",
                menuName: "일정 관리",
                menuPath: "/schedules",
                menuIcon: "CalendarDays",
                sortOrder: 2,
                children: [],
            },
        ],
    };

    let profile = oldProfile;
    let permissions = oldPermissions;
    let profileReads = 0;
    let permissionReads = 0;

    const getProfile = createUserProfileCache(cache, async () => {
        profileReads++;
        return profile;
    });

    const getPermissions = createEffectivePermissionsCache(cache, async () => {
        permissionReads++;
        return permissions;
    });

    const probeKey = createRedisCacheKey("test-recovery", randomUUID());
    const keys = [
        getUserProfileCacheKey(identity, oldVersion),
        getUserProfileCacheKey(identity, newVersion),
        getEffectivePermissionsCacheKey(identity.userId, oldVersion),
        getEffectivePermissionsCacheKey(identity.userId, newVersion),
    ];

    try {
        console.log(live ? "실제 Redis 장애 복구 테스트" : "모의 Redis 장애 복구 테스트");

        // 정상 상태에서 캐시를 채우고 DB 재조회가 생략되는지 확인합니다.
        await getProfile(identity, oldVersion);
        await getPermissions(identity.userId, oldVersion);
        assert.deepEqual(await getProfile(identity, oldVersion), oldProfile);
        assert.deepEqual(await getPermissions(identity.userId, oldVersion), oldPermissions);
        assert.equal(profileReads, 1);
        assert.equal(permissionReads, 1);
        console.log("[PASS] 정상 상태의 사용자 및 권한 캐시 적중");

        await env.disconnect();
        await waitForCache(cache, probeKey, false, 10000);
        console.log("[PASS] Redis 연결 장애 확인");

        // Redis가 중단된 상태에서는 원본 DB 조회를 사용해야 합니다.
        assert.deepEqual(await getProfile(identity, oldVersion), oldProfile);
        assert.deepEqual(await getPermissions(identity.userId, oldVersion), oldPermissions);
        assert.equal(profileReads, 2);
        assert.equal(permissionReads, 2);
        console.log("[PASS] Redis 장애 시 사용자 정보 및 권한 DB 대체 조회");

        // DB에서 데이터 변경 및 공통 버전 증가가 커밋된 상황을 재현합니다.
        profile = { ...oldProfile, departmentName: "변경 후 부서" };
        permissions = {
            ...oldPermissions,
            menus: ["DASHBOARD"],
            permissions: ["DASHBOARD_READ"],
            sidebarMenus: [oldPermissions.sidebarMenus[0]],
        };

        assert.deepEqual(await getProfile(identity, newVersion), profile);
        assert.deepEqual(await getPermissions(identity.userId, newVersion), permissions);
        assert.equal(profileReads, 3);
        assert.equal(permissionReads, 3);
        console.log("[PASS] Redis 장애 중 부서 변경 및 일정 권한 회수 반영");

        await env.reconnect();
        await waitForCache(cache, probeKey, true, 60000);
        console.log("[PASS] Redis 재연결 및 캐시 복구 확인");

        // 재시작 시 예전 키가 남아 있는 상황도 확실히 재현합니다.
        assert.equal(await cache.write(keys[0], oldProfile, 300), "STORED");
        assert.equal(await cache.write(keys[2], {
            userId: identity.userId,
            version: oldVersion.toString(),
            permissions: oldPermissions,
        }, 300), "STORED");

        // 새 버전으로만 조회하므로 과거 권한은 복원되지 않아야 합니다.
        assert.deepEqual(await getProfile(identity, newVersion), profile);
        assert.deepEqual(await getPermissions(identity.userId, newVersion), permissions);
        assert.equal(profileReads, 4);
        assert.equal(permissionReads, 4);
        console.log("[PASS] 복구 후 이전 버전의 사용자 정보 및 권한 미사용");

        // 최신 데이터가 Redis에 다시 저장되어 DB 조회를 줄이는지 확인합니다.
        assert.deepEqual(await getProfile(identity, newVersion), profile);
        assert.deepEqual(await getPermissions(identity.userId, newVersion), permissions);
        assert.equal(profileReads, 4);
        assert.equal(permissionReads, 4);
        console.log("[PASS] 최신 버전 캐시 저장 및 DB 조회 절감 복구");

        // DB 버전을 제공할 수 없는 경우에는 항상 원본 데이터로 조회합니다.
        assert.deepEqual(await getProfile(identity, null), profile);
        assert.deepEqual(await getPermissions(identity.userId, null), permissions);
        assert.equal(profileReads, 5);
        assert.equal(permissionReads, 5);
        console.log("[PASS] DB 버전 미확인 시 캐시 우회");

    } finally {
        // 테스트 전용 키만 삭제합니다. Redis 장애 시 남은 키는 TTL로 만료됩니다.
        for (const key of keys) {
            await cache.remove(key);
        }

        env.close();
    }

    console.log("\n사용자 정보 및 유효 권한 캐시 장애 복구 테스트 완료");
}

// 실제 Redis 클라이언트의 자동 재연결 타이머가 남지 않도록 종료합니다.
main().then(
    () => process.exit(0),
    (error: unknown) => {
        console.error(error);
        process.exit(1);
    }
);
