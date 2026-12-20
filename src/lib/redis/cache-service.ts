import {
    isRedisCacheKey,
    isRedisCacheTtl,
    REDIS_CACHE_SETTINGS as SETTINGS,
} from "./cache-policy";

import { logInfrastructure } from "../logging/infrastructure-logger";

/**
 * 공통 캐시에서 사용하는 최소 Redis 명령 인터페이스
 *
 * 기존 Redis 클라이언트를 재사용하며 테스트에서는 별도의 구현을 전달합니다.
 */
export interface RedisCacheClient {
    get(key: string): Promise<string | null>;
    setWithTtl(key: string, seconds: number, value: string): Promise<unknown>;
    del(key: string): Promise<unknown>;
}

/**
 * 캐시 조회 결과
 *
 * MISS: 해당 키가 없거나 만료됨
 * INVALID: 저장 형식 또는 업무 데이터 검증 실패
 * UNAVAILABLE: Redis 장애 또는 응답 대기 시간 초과
 *
 * HIT 이외의 경우 호출자가 원본 DB를 조회하도록 구분합니다.
 */
export type RedisCacheReadResult<T> =
    | { status: "HIT"; value: T }
    | { status: "MISS" | "INVALID" | "UNAVAILABLE" };

export type RedisCacheWriteResult =
    "STORED" | "INVALID" | "UNAVAILABLE";

export type RedisCacheDeleteResult =
    "DELETED" | "UNAVAILABLE";

interface RedisCacheOptions {
    timeoutMs?: number;
    cooldownMs?: number;
}

/** 잘못된 내부 키 사용은 Redis 장애로 처리하지 않습니다. */
function assertCacheKey(key: string): void {

    if (!isRedisCacheKey(key)) {
        throw new Error("공통 캐시 영역의 키만 사용할 수 있습니다.");
    }
}

/**
 * 공통 Redis 캐시 서비스 생성
 *
 * - 연결 객체를 직접 생성하지 않고 기존 클라이언트 공급자를 사용
 * - 읽기, 저장, 삭제에 동일한 장애 대응 정책 적용
 * - 모든 값은 JSON으로 저장하고 조회 시 업무별 유효성 검사 수행
 * - 응답 제한 시간 및 장애 재시도 간격 관리
 *
 * 캐시 삭제는 성능 최적화 목적이며 인증 무효화의 유일한 근거로
 * 사용하면 안 됩니다. 보안 판단은 DB에서 검증한 버전을 기준으로 합니다.
 */
export function createRedisCache(
    getClient: () => Promise<RedisCacheClient>,
    options: RedisCacheOptions = {}
) {

    const timeoutMs = options.timeoutMs ?? SETTINGS.OPERATION_TIMEOUT_MS;
    const cooldownMs = options.cooldownMs ?? SETTINGS.FAILURE_COOLDOWN_MS;

    if (
        !Number.isSafeInteger(timeoutMs) ||
        timeoutMs <= 0 ||
        !Number.isSafeInteger(cooldownMs) ||
        cooldownMs < 0
    ) {
        throw new Error("유효하지 않은 캐시 대기 시간 설정입니다.");
    }

    // 프로세스 단위로 캐시 장애 재시도 시점을 관리합니다.
    let retryAfter = 0;

    /**
     * 캐시 연결 및 명령 실행에 하나의 제한 시간을 적용합니다.
     *
     * 연결 준비 전에 시간이 초과되면 뒤늦게 명령을 시작하지 않습니다.
     * 이미 Redis에 전송한 명령은 실행을 취소할 수 있다고 가정하지 않습니다.
     * 따라서 쓰기에는 TTL을 지정하고 업무별 버전 키를 사용해야 합니다.
     */
    async function execute<T>(
        operation: (client: RedisCacheClient) => Promise<T>
    ): Promise<
        | { available: true; value: T }
        | { available: false }
    > {

        if (Date.now() < retryAfter) {
            return { available: false };
        }

        let timer: ReturnType<typeof setTimeout> | undefined;
        let expired = false;

        const command = async () => {

            const client = await getClient();

            if (expired) {
                throw new Error("캐시 요청 대기 시간이 초과되었습니다.");
            }

            return operation(client);
        };

        try {
            const value = await Promise.race([
                command(),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(() => {
                        expired = true;
                        reject(new Error("캐시 요청 대기 시간이 초과되었습니다."));
                    }, timeoutMs);
                }),
            ]);

            return {
                available: true,
                value,
            };

        } catch (error) {
            logInfrastructure(
                "redis.cacheFallback",
                "warn",
                "Redis 캐시 사용 불가: DB 대체 조회",
                { module: "REDIS", operation: "cacheFallback" },
                error
            );

            // 동일 장애로 업무 요청이 계속 지연되지 않도록 합니다.
            retryAfter = Date.now() + cooldownMs;

            return { available: false };

        } finally {
            if (timer !== undefined) {
                clearTimeout(timer);
            }
        }
    }

    /**
     * JSON 캐시 조회
     *
     * TypeScript 타입만으로 외부 데이터를 신뢰하지 않고,
     * 호출자가 제공한 업무 데이터 검증 함수를 적용합니다.
     */
    async function read<T>(
        key: string,
        validate: (value: unknown) => value is T
    ): Promise<RedisCacheReadResult<T>> {

        assertCacheKey(key);

        const result = await execute((client) => client.get(key));

        if (!result.available) {
            return { status: "UNAVAILABLE" };
        }

        if (result.value === null) {
            return { status: "MISS" };
        }

        if (Buffer.byteLength(result.value, "utf8") > SETTINGS.MAX_VALUE_BYTES) {
            return { status: "INVALID" };
        }

        try {
            const value: unknown = JSON.parse(result.value);

            if (!validate(value)) {
                return { status: "INVALID" };
            }

            return {
                status: "HIT",
                value,
            };

        } catch {
            return { status: "INVALID" };
        }
    }

    /**
     * JSON 캐시 저장
     *
     * 직렬화 불가 데이터와 과도한 크기의 값을 거부합니다.
     * SET 명령의 EX 옵션을 사용하여 값 등록과 만료 시간 설정을 한 명령으로 처리합니다.
     */
    async function write(
        key: string,
        value: unknown,
        ttlSeconds: number
    ): Promise<RedisCacheWriteResult> {

        assertCacheKey(key);

        if (!isRedisCacheTtl(ttlSeconds)) {
            throw new Error("유효하지 않은 캐시 만료 시간입니다.");
        }

        let serialized: string | undefined;

        try {
            serialized = JSON.stringify(value);
        } catch {
            return "INVALID";
        }

        if (
            serialized === undefined ||
            Buffer.byteLength(serialized, "utf8") > SETTINGS.MAX_VALUE_BYTES
        ) {
            return "INVALID";
        }

        const payload = serialized;

        const result = await execute((client) =>
            client.setWithTtl(key, ttlSeconds, payload)
        );

        return result.available ? "STORED" : "UNAVAILABLE";
    }

    /**
     * 특정 캐시 키 삭제
     *
     * 키가 이미 없어도 삭제 요청은 정상 처리로 간주합니다.
     * 다른 업무의 데이터 보호를 위해 Redis 전체 삭제는 제공하지 않습니다.
     */
    async function remove(
        key: string
    ): Promise<RedisCacheDeleteResult> {

        assertCacheKey(key);

        const result = await execute((client) => client.del(key));

        return result.available ? "DELETED" : "UNAVAILABLE";
    }

    return {
        read,
        write,
        remove,
    };
}
