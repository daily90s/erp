import type {
    UserProfileIdentity,
    UserProfileSummary,
} from "./user-profile-cache";

import type {
    EffectivePermissions,
} from "../permissions/effective/service";

import { withServiceLogging } from "@/lib/logging/service-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 인증 이후 공통 조회에서 사용할 외부 의존성
 *
 * 현재 DB 버전과 기존 사용자 정보 및 권한 캐시 서비스를 연결합니다.
 * 테스트에서는 Redis와 MySQL 연결 없이 동일한 조회 흐름을 검증합니다.
 */
interface AuthCacheReadDependencies {
    readVersion: () => Promise<bigint | null>;
    readProfile: (
        identity: UserProfileIdentity,
        version: bigint | null
    ) => Promise<UserProfileSummary | null>;
    readPermissions: (
        userId: number,
        version: bigint | null
    ) => Promise<EffectivePermissions>;
}

/** 현재 로그인 사용자 조회 API에 필요한 기본 정보 및 유효 권한 */
interface CurrentUserData {
    profile: UserProfileSummary | null;
    effectivePermissions: EffectivePermissions;
}

/**
 * 인증 완료 후 사용할 공통 캐시 조회 서비스 생성
 *
 * - JWT, 인증 버전 및 계정 활성 상태는 호출자가 DB에서 먼저 검사합니다.
 * - 요청마다 DB에서 캐시 버전을 확인하며 이전 버전을 재사용하지 않습니다.
 * - 조회 과정에서 버전 변경이 확인되면 캐시를 우회하여 DB를 다시 조회합니다.
 * - Redis 장애 및 캐시 데이터 오류는 기존 캐시 서비스의 DB 대체 정책을 사용합니다.
 * - 업무 트랜잭션 내부의 권한 검사는 이 서비스로 대체하지 않습니다.
 */
export function createAuthCacheReader(
    dependencies: AuthCacheReadDependencies
) {

    /** DB 버전이 없거나 조회에 실패하면 캐시를 사용하지 않습니다. */
    async function readVersion(): Promise<bigint | null> {
        try {
            const version = await dependencies.readVersion();

            return typeof version === "bigint" && version > BigInt(0)
                ? version
                : null;
        } catch (error) {
            logger.warnError("[Auth Cache] 데이터 버전 조회 실패", error, { module: "AUTH" });
            return null;
        }
    }

    /**
     * 같은 DB 버전으로 조회를 시작하고 완료 후 버전을 다시 확인합니다.
     *
     * 조회 중 커밋된 권한 변경이 발견되면 이전 캐시 결과를 반환하지 않습니다.
     * 변경이 계속되더라도 무한 재시도하지 않고 기존 DB 직접 조회로 대체합니다.
     * DB 자체의 업무 조회 오류는 숨기지 않고 호출자에게 전달합니다.
     */
    async function readWithVersion<T>(
        read: (version: bigint | null) => Promise<T>
    ): Promise<T> {
        const version = await readVersion();
        const result = await read(version);

        if (version === null) {
            return result;
        }

        const latestVersion = await readVersion();

        if (latestVersion !== version) {
            return read(null);
        }

        return result;
    }

    /** 인증된 현재 사용자의 유효 권한 조회 */
    async function getPermissions(
        userId: number
    ): Promise<EffectivePermissions> {
        return readWithVersion((version) =>
            dependencies.readPermissions(userId, version)
        );
    }

    /** 기본 정보와 유효 권한을 동일한 버전으로 조회 */
    async function getCurrentUserData(
        identity: UserProfileIdentity
    ): Promise<CurrentUserData> {
        return readWithVersion(async (version) => {
            const [profile, effectivePermissions] = await Promise.all([
                dependencies.readProfile(identity, version),
                dependencies.readPermissions(identity.userId, version),
            ]);

            return {
                profile,
                effectivePermissions,
            };
        });
    }

    return {
        getPermissions: withServiceLogging("AUTH", "getPermissions", getPermissions),
        getCurrentUserData: withServiceLogging("AUTH", "getCurrentUserData", getCurrentUserData),
    };
}
