import { createClient } from "redis";

/**
 * Redis 클라이언트 타입
 */
type RedisClient = ReturnType<typeof createClient>;

/**
 * 개발 환경에서 Hot Reload로 인한
 * Redis 클라이언트 및 연결 작업 중복 생성을 방지하기 위한 전역 객체
 */
const globalForRedis = globalThis as unknown as {
    redis: RedisClient | undefined;
    redisConnectionPromise: Promise<unknown> | null | undefined;
};

/**
 * Redis 연결 환경변수 검증
 */
const redisUrl = process.env.REDIS_URL;

if (!redisUrl) {
    throw new Error("REDIS_URL 환경변수가 설정되지 않았습니다.");
}

/**
 * Redis 클라이언트 생성
 */
const redis =
    globalForRedis.redis ??
    createClient({
        url: redisUrl,

        socket: {
            /**
             * 개별 연결 시도 제한 시간 (3초)
             */
            connectTimeout: 3000,

            /**
             * 재연결 정책
             */
            reconnectStrategy: (retries) => {
                // 최대 3회 재연결 시도
                if (retries >= 3) {
                    return new Error("Redis 재연결 횟수 초과");
                }

                // 재연결 대기 시간 점진적 증가
                return Math.min((retries + 1) * 500, 3000);
            },
        },

        /**
         * 연결되지 않은 상태에서 명령어 대기열 사용 방지
         */
        disableOfflineQueue: true,
    });

/**
 * Redis 연결 상태 및 오류 이벤트 처리
 *
 * Hot Reload로 인한 이벤트 리스너 중복 등록을 방지한다.
 */
if (!globalForRedis.redis) {
    // Redis 연결 시작
    redis.on("connect", () => {
        console.info("[Redis] 서버 연결 중");
    });

    // Redis 연결 완료 및 명령어 실행 가능
    redis.on("ready", () => {
        console.info("[Redis] 서버 연결 완료");
    });

    // Redis 재연결 시도
    redis.on("reconnecting", () => {
        console.warn("[Redis] 서버 재연결 시도");
    });

    // Redis 연결 오류
    redis.on("error", (error) => {
        console.error("[Redis] 연결 오류:", error);
    });

    // Redis 연결 종료
    redis.on("end", () => {
        console.info("[Redis] 서버 연결 종료");
    });
}

/**
 * 개발 환경에서 Redis 클라이언트 재사용
 */
if (process.env.NODE_ENV !== "production") {
    globalForRedis.redis = redis;
}

async function withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        return await Promise.race([
            promise,
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                    reject(new Error("Redis 요청 대기 시간 초과"));
                }, timeoutMs);
            }),
        ]);
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

/**
 * Redis 클라이언트 연결 및 반환
 *
 * 동시 연결 요청 및 Hot Reload 발생 시
 * 기존 연결 작업을 재사용한다.
 */
export async function getRedisClient(): Promise<RedisClient> {
    if (redis.isReady) {
        return redis;
    }

    if (!globalForRedis.redisConnectionPromise && !redis.isOpen) {
        globalForRedis.redisConnectionPromise =
            redis.connect().finally(() => {
                globalForRedis.redisConnectionPromise = null;
            });
    }

    if (globalForRedis.redisConnectionPromise) {
        await withTimeout(
            globalForRedis.redisConnectionPromise,
            5000
        );
    }

    if (!redis.isReady) {
        throw new Error("Redis 서버에 연결할 수 없습니다.");
    }

    return redis;
}