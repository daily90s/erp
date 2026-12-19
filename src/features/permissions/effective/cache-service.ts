import {
    createRedisCacheKey,
    REDIS_CACHE_SETTINGS,
} from "../../../lib/redis/cache-policy";

import type {
    createRedisCache,
} from "../../../lib/redis/cache-service";

import type { EffectivePermissions } from "./service";

import {
    isEffectivePermissions,
    isEffectivePermissionsCacheEntry,
    type EffectivePermissionsCacheEntry,
} from "./cache-validation";

/** 실제 Redis 또는 단위 테스트용 캐시를 전달하기 위한 인터페이스 */
type PermissionCache = Pick<
    ReturnType<typeof createRedisCache>,
    "read" | "write"
>;

/**
 * 기존 DB 기반 유효 권한 계산 함수
 *
 * 트랜잭션 내부 권한 검사는 기존 DB 계산 함수를 직접 사용합니다.
 */
type PermissionLoader = (userId: number) => Promise<EffectivePermissions>;

/** 공통 캐시 조회에 사용할 내부 사용자 식별값 검증 */
function assertUserId(userId: number): void {

    if (!Number.isSafeInteger(userId) || userId <= 0) {
        throw new Error("유효하지 않은 권한 조회 사용자 식별값입니다.");
    }
}

/**
 * 사용자별 권한 버전 캐시 키
 *
 * 권한 변경 후 DB의 버전이 증가하면 이전 버전의 키를
 * 재사용하지 않습니다. 이전 키는 만료 시간으로 정리합니다.
 */
export function getEffectivePermissionsCacheKey(
    userId: number,
    version: bigint
): string {

    assertUserId(userId);

    if (typeof version !== "bigint" || version < BigInt(0)) {
        throw new Error("유효하지 않은 권한 데이터 버전입니다.");
    }

    return createRedisCacheKey("permissions", userId, version);
}

/**
 * 공통 유효 권한 캐시 조회 서비스 생성
 *
 * - 기존 유효 권한 계산 결과 전체를 저장
 * - 사용자 ID, DB 권한 버전 및 데이터 구조 확인
 * - 미적중 및 손상 시 DB 권한 재계산
 * - Redis 장애 및 DB 버전 미확인 시 DB 직접 조회
 *
 * 호출자는 서버에서 검증한 사용자 ID와 현재 DB 권한 버전을
 * 전달해야 합니다. 권한 변경과 버전 증가는 같은 DB 트랜잭션에서
 * 처리되어야 합니다. 인증 후 공통 조회 서비스에서 연결합니다.
 */
export function createEffectivePermissionsCache(
    cache: PermissionCache,
    loadPermissions: PermissionLoader
) {

    return async function getPermissions(
        userId: number,
        version: bigint | null
    ): Promise<EffectivePermissions> {

        assertUserId(userId);

        const key = version === null
            ? null
            : getEffectivePermissionsCacheKey(userId, version);

        let canWrite = false;

        if (key !== null && version !== null) {
            const result = await cache.read(
                key,
                (value): value is EffectivePermissionsCacheEntry =>
                    isEffectivePermissionsCacheEntry(value, userId, version)
            );

            if (result.status === "HIT") {
                return result.value.permissions;
            }

            // 장애 중에는 불필요한 캐시 저장 요청을 추가하지 않습니다.
            canWrite = result.status !== "UNAVAILABLE";
        }

        // DB 계산 오류를 빈 권한 목록 또는 이전 캐시로 대체하지 않습니다.
        const permissions = await loadPermissions(userId);

        // 기존 DB 계산 결과는 그대로 반환하되 검증되지 않은 값은 저장하지 않습니다.
        if (
            key !== null &&
            version !== null &&
            canWrite &&
            isEffectivePermissions(permissions)
        ) {
            const entry: EffectivePermissionsCacheEntry = {
                userId,
                version: version.toString(),
                permissions,
            };

            // BigInt 버전은 JSON 저장이 가능한 문자열로 변환합니다.
            await cache.write(
                key,
                entry,
                REDIS_CACHE_SETTINGS.PERMISSION_TTL_SECONDS
            );
        }

        return permissions;
    };
}
