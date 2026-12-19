import {
    createRedisCacheKey,
    REDIS_CACHE_SETTINGS,
} from "../../lib/redis/cache-policy";

import type {
    createRedisCache,
} from "../../lib/redis/cache-service";

/**
 * 인증 완료 후 전달받는 사용자 식별 정보
 *
 * 요청 본문의 사용자 ID가 아닌 공통 서버 인증 결과를 사용합니다.
 * 인증 자체는 이 서비스에서 수행하지 않습니다.
 */
export interface UserProfileIdentity {
    userId: number;
    employeeId: number;
}

/**
 * 공통 화면에 표시할 사용자 기본 정보
 *
 * JWT, 로그인 ID, 비밀번호, 계정 상태, 권한 및 상세 개인정보를
 * 포함하지 않습니다. 내 정보 화면의 상세 조회와는 분리합니다.
 */
export interface UserProfileSummary extends UserProfileIdentity {
    employeeName: string;
    employeeNumber: string;
    departmentName: string;
}

/**
 * 캐시 서비스가 사용하는 외부 의존성
 *
 * 실제 Redis와 DB 대신 테스트용 구현을 전달할 수 있습니다.
 */
type ProfileCache = Pick<
    ReturnType<typeof createRedisCache>,
    "read" | "write"
>;

type ProfileLoader = (
    identity: UserProfileIdentity
) => Promise<UserProfileSummary | null>;

/** 내부 서비스에서 사용하는 사용자 및 사원 식별값 검증 */
function isValidId(value: number): boolean {
    return Number.isSafeInteger(value) && value > 0;
}

/**
 * 공통 화면 표시용 캐시 데이터의 형식과 소유자 검증
 *
 * Redis에 잘못된 값이 저장되어 있거나 다른 사용자 데이터가
 * 잘못 연결된 경우 원본 DB를 다시 조회하도록 합니다.
 */
function isUserProfileSummary(
    value: unknown,
    identity: UserProfileIdentity
): value is UserProfileSummary {

    if (
        typeof value !== "object" ||
        value === null ||
        Array.isArray(value)
    ) {
        return false;
    }

    const profile = value as Record<string, unknown>;

    return (
        profile.userId === identity.userId &&
        profile.employeeId === identity.employeeId &&
        typeof profile.employeeName === "string" &&
        profile.employeeName.length <= 100 &&
        typeof profile.employeeNumber === "string" &&
        profile.employeeNumber.length <= 20 &&
        typeof profile.departmentName === "string" &&
        profile.departmentName.length <= 100
    );
}

/**
 * 허용된 공통 화면 표시 정보만 반환
 *
 * 캐시의 추가 필드가 API 응답 또는 다음 캐시 저장에
 * 의도치 않게 포함되지 않도록 명시적으로 구성합니다.
 */
function selectProfile(
    value: UserProfileSummary
): UserProfileSummary {
    return {
        userId: value.userId,
        employeeId: value.employeeId,
        employeeName: value.employeeName,
        employeeNumber: value.employeeNumber,
        departmentName: value.departmentName,
    };
}

/**
 * 사용자 정보 캐시 키
 *
 * 사용자 ID, 사원 ID와 DB에서 확인한 데이터 버전을 함께 사용합니다.
 * 사원 또는 부서 정보가 변경되어 버전이 증가하면 이전 키를
 * 조회하지 않습니다. 이전 키는 TTL 경과 후 자동 만료됩니다.
 */
export function getUserProfileCacheKey(
    identity: UserProfileIdentity,
    dataVersion: bigint
): string {

    if (
        !isValidId(identity.userId) ||
        !isValidId(identity.employeeId) ||
        typeof dataVersion !== "bigint" ||
        dataVersion < BigInt(0)
    ) {
        throw new Error("유효하지 않은 사용자 정보 캐시 식별값입니다.");
    }

    return createRedisCacheKey(
        "profile",
        identity.userId,
        identity.employeeId,
        dataVersion
    );
}

/**
 * 사용자 기본 정보 캐시 조회 서비스 생성
 *
 * - 캐시 적중: 검증된 화면 표시 정보 반환
 * - 캐시 미적중 또는 손상: DB 조회 후 캐시 저장
 * - Redis 장애: DB 직접 조회
 * - 원본 사원 정보 없음: null 반환 (캐시에 저장하지 않음)
 *
 * DB에서 읽은 데이터 버전이 없는 경우 Redis를 사용하지 않습니다.
 * 인증 후 공통 조회 서비스에서 확인한 DB 버전을 사용합니다.
 */
export function createUserProfileCache(
    cache: ProfileCache,
    loadProfile: ProfileLoader
) {

    return async function getUserProfile(
        identity: UserProfileIdentity,
        dataVersion: bigint | null
    ): Promise<UserProfileSummary | null> {

        if (
            !isValidId(identity.userId) ||
            !isValidId(identity.employeeId)
        ) {
            throw new Error("유효하지 않은 사용자 식별값입니다.");
        }

        // 호출 도중 외부에서 전달 객체의 값이 변경되지 않도록 고정합니다.
        const owner = {
            userId: identity.userId,
            employeeId: identity.employeeId,
        };

        const key = dataVersion === null
            ? null
            : getUserProfileCacheKey(owner, dataVersion);

        let canWrite = false;

        if (key !== null) {
            const result = await cache.read(
                key,
                (value): value is UserProfileSummary =>
                    isUserProfileSummary(value, owner)
            );

            if (result.status === "HIT") {
                return selectProfile(result.value);
            }

            // 장애 중에는 추가 저장 요청으로 업무 조회를 지연시키지 않습니다.
            canWrite = result.status !== "UNAVAILABLE";
        }

        // DB 오류는 캐시 미적중 또는 정상적인 빈 결과로 숨기지 않습니다.
        const profile = await loadProfile(owner);

        if (profile === null) {
            return null;
        }

        if (!isUserProfileSummary(profile, owner)) {
            throw new Error("사용자 기본 정보가 일치하지 않습니다.");
        }

        const summary = selectProfile(profile);

        if (key !== null && canWrite) {
            // Redis 저장에 실패하더라도 DB에서 정상 조회한 정보를 반환합니다.
            await cache.write(
                key,
                summary,
                REDIS_CACHE_SETTINGS.PROFILE_TTL_SECONDS
            );
        }

        return summary;
    };
}
