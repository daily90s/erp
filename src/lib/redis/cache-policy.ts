/**
 * 공통 Redis 캐시 정책
 *
 * 캐시는 원본 DB의 조회 비용을 줄이기 위한 보조 저장소입니다.
 * 사용자 인증 및 권한 검증의 최종 기준으로 단독 사용하지 않습니다.
 */
export const REDIS_CACHE_SETTINGS = {
    KEY_PREFIX: "erp:cache:v1",
    MAX_KEY_LENGTH: 200,
    MAX_VALUE_BYTES: 512 * 1024,
    MAX_TTL_SECONDS: 3600,

    // 연결 대기 및 명령 실행을 포함한 전체 캐시 요청 제한 시간
    OPERATION_TIMEOUT_MS: 200,

    // Redis 장애 중 매 요청마다 동일한 연결을 기다리지 않습니다.
    FAILURE_COOLDOWN_MS: 5000,

    // 최초 적용 기준이며 추후 운영 환경에 맞게 조정합니다.
    PROFILE_TTL_SECONDS: 300,
    PERMISSION_TTL_SECONDS: 300,
} as const;

/**
 * 캐시 키 구성
 *
 * 업무 구분, 사용자 식별값, 권한 버전 등을 조합합니다.
 * 비밀번호, JWT, 이메일 등의 민감한 정보는 키에 포함하지 않습니다.
 * 구분 문자를 제한하여 다른 업무의 키와 충돌하지 않도록 합니다.
 */
export function createRedisCacheKey(
    ...parts: readonly (string | number | bigint)[]
): string {

    if (
        !parts.length ||
        parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(String(part)))
    ) {
        throw new Error("유효하지 않은 캐시 키 구성값입니다.");
    }

    const key = [
        REDIS_CACHE_SETTINGS.KEY_PREFIX,
        ...parts.map(String),
    ].join(":");

    if (!isRedisCacheKey(key)) {
        throw new Error("유효하지 않은 캐시 키입니다.");
    }

    return key;
}

/** 공통 캐시 영역 이외의 Redis 키 접근을 제한합니다. */
export function isRedisCacheKey(value: string): boolean {
    return (
        value.length <= REDIS_CACHE_SETTINGS.MAX_KEY_LENGTH &&
        value.startsWith(`${REDIS_CACHE_SETTINGS.KEY_PREFIX}:`) &&
        /^[A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)+$/.test(value)
    );
}

/** 모든 캐시에는 만료 시간을 지정합니다. */
export function isRedisCacheTtl(value: number): boolean {
    return (
        Number.isSafeInteger(value) &&
        value > 0 &&
        value <= REDIS_CACHE_SETTINGS.MAX_TTL_SECONDS
    );
}
