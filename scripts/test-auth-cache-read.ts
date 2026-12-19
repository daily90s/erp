import assert from "node:assert/strict";

import { createAuthCacheReader } from "../src/features/auth/cache-read-service";
import { createUserProfileCache } from "../src/features/auth/user-profile-cache";
import { createEffectivePermissionsCache } from "../src/features/permissions/effective/cache-service";
import type { EffectivePermissions } from "../src/features/permissions/effective/service";
import { createRedisCache } from "../src/lib/redis/cache-service";

/**
 * 실제 공통 캐시 서비스를 메모리 저장소와 모의 DB에 연결하여
 * 인증 후 조회 경로의 버전 검증 및 장애 대응을 검증합니다.
 * 실제 사용자 데이터와 Redis 키를 변경하지 않습니다.
 */
async function main(): Promise<void> {
    const identity = { userId: 101, employeeId: 201 };
    const rows = new Map<string, string>();

    let version = BigInt(1);
    let versionAvailable = true;
    let redisAvailable = true;
    let employeeName = "캐시 테스트";
    let roles = ["USER", "ADMIN"];
    let profileReads = 0;
    let permissionReads = 0;
    let redisReads = 0;
    let changeDuringLookup = false;
    let failAfterLookup = false;
    let failPermissions = false;

    const cache = createRedisCache(async () => {
        if (!redisAvailable) {
            throw new Error("모의 Redis 장애");
        }

        return {
            async get(key) {
                redisReads++;
                const value = rows.get(key) ?? null;

                // 이전 권한을 읽는 사이에 DB 권한 회수가 커밋된 상황을 모의합니다.
                if (changeDuringLookup) {
                    changeDuringLookup = false;
                    roles = ["USER"];
                    version++;
                }

                if (failAfterLookup) {
                    failAfterLookup = false;
                    versionAvailable = false;
                }

                return value;
            },
            async setWithTtl(key, _seconds, value) {
                rows.set(key, value);
            },
            async del(key) {
                rows.delete(key);
            },
        };
    }, { cooldownMs: 0 });

    const readProfile = createUserProfileCache(cache, async (user) => {
        profileReads++;
        return {
            ...user,
            employeeName,
            employeeNumber: "EMP201",
            departmentName: "개발팀",
        };
    });

    const readPermissions = createEffectivePermissionsCache(cache, async () => {
        permissionReads++;

        if (failPermissions) {
            throw new Error("DB 권한 조회 실패");
        }

        const permissions: EffectivePermissions = {
            canAccessSystemManagement: roles.includes("ADMIN"),
            roles: [...roles],
            menus: ["DASHBOARD"],
            permissions: ["DASHBOARD_READ"],
            basicReadPermissions: ["DASHBOARD_READ"],
            sidebarMenus: [{
                menuId: 1,
                menuCode: "DASHBOARD",
                menuName: "홈",
                menuPath: "/",
                menuIcon: "House",
                sortOrder: 0,
                children: [],
            }],
        };

        return permissions;
    });

    const reader = createAuthCacheReader({
        async readVersion() {
            if (!versionAvailable) {
                // 관리 행 누락 또는 확인 실패 시 이전 캐시를 사용하지 않습니다.
                return null;
            }

            return version;
        },
        readProfile,
        readPermissions,
    });

    /** 최초 조회는 원본 DB, 이후 조회는 동일 버전의 캐시를 사용합니다. */
    const first = await reader.getCurrentUserData(identity);
    const second = await reader.getCurrentUserData(identity);
    assert.deepEqual(first, second);
    assert.equal(profileReads, 1);
    assert.equal(permissionReads, 1);
    assert(first.effectivePermissions.roles.includes("ADMIN"));
    console.log("[PASS] 현재 사용자 통합 조회 및 캐시 적중");

    /** API와 페이지 권한 검사가 사용하는 단독 권한 조회도 캐시를 공유합니다. */
    await reader.getPermissions(identity.userId);
    assert.equal(permissionReads, 1);
    console.log("[PASS] 공통 권한 검사와 현재 사용자 조회 캐시 공유");

    /** 캐시 값이 반환되기 직전에 버전이 증가하면 이전 권한을 버립니다. */
    changeDuringLookup = true;
    const revoked = await reader.getPermissions(identity.userId);
    assert(!revoked.roles.includes("ADMIN"));
    assert.equal(revoked.canAccessSystemManagement, false);
    console.log("[PASS] 조회 중 권한 회수 및 이전 버전 결과 차단");

    /** 버전 증가 후 사용자 정보 역시 기존 키 대신 DB 최신 값을 읽습니다. */
    employeeName = "변경된 사원명";
    version++;
    const changed = await reader.getCurrentUserData(identity);
    assert.equal(changed.profile?.employeeName, employeeName);
    assert(!changed.effectivePermissions.roles.includes("ADMIN"));
    console.log("[PASS] 새 버전의 기본 정보 및 권한 반영");

    /** 조회 전 버전 확인 실패 시 Redis 접근 자체를 생략합니다. */
    versionAvailable = false;
    const readsBeforeFallback = redisReads;
    await reader.getCurrentUserData(identity);
    assert.equal(redisReads, readsBeforeFallback);
    console.log("[PASS] 초기 버전 미확인 시 캐시 우회");

    /** 캐시 적중 후 버전을 확인할 수 없게 되어도 DB를 다시 조회합니다. */
    versionAvailable = true;
    failAfterLookup = true;
    const readsBeforeRecheck = permissionReads;
    await reader.getPermissions(identity.userId);
    assert.equal(permissionReads, readsBeforeRecheck + 1);
    console.log("[PASS] 최종 버전 미확인 시 DB 재조회");

    /** Redis 장애 시 DB를 사용하고 복구 후에는 최신 버전의 캐시를 구성합니다. */
    versionAvailable = true;
    redisAvailable = false;
    version++;
    employeeName = "장애 중 변경";
    const fallback = await reader.getCurrentUserData(identity);
    assert.equal(fallback.profile?.employeeName, employeeName);

    redisAvailable = true;
    await reader.getCurrentUserData(identity);
    const profileReadsAfterRecovery = profileReads;
    const permissionReadsAfterRecovery = permissionReads;
    await reader.getCurrentUserData(identity);
    assert.equal(profileReads, profileReadsAfterRecovery);
    assert.equal(permissionReads, permissionReadsAfterRecovery);
    console.log("[PASS] Redis 장애 DB 대체 및 복구 후 캐시 적중");

    /** DB 권한 조회 자체가 실패하면 기존 권한이나 빈 권한으로 대체하지 않습니다. */
    failPermissions = true;
    versionAvailable = false;
    await assert.rejects(
        () => reader.getPermissions(identity.userId),
        /DB 권한 조회 실패/
    );
    console.log("[PASS] DB 권한 조회 오류 전달");

    /** 버전 조회 예외는 null 버전으로 처리하되 최신 DB 권한은 그대로 반환합니다. */
    const exceptionReader = createAuthCacheReader({
        async readVersion() {
            throw new Error("버전 조회 실패 모의");
        },
        readProfile,
        readPermissions,
    });
    failPermissions = false;
    const readsBeforeException = redisReads;
    await exceptionReader.getPermissions(identity.userId);
    assert.equal(redisReads, readsBeforeException);
    console.log("[PASS] DB 버전 조회 예외 시 캐시 우회");

    console.log("\n인증 후 캐시 조회 연동 테스트 완료");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
