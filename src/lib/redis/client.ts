import { createClient } from "redis";

import { logInfrastructure } from "@/lib/logging/infrastructure-logger";

/**
 * Redis 클라이언트 타입
 */
type RedisClient = ReturnType<typeof createClient>;

/**
 * Redis 연결 설정
 *
 * - 개별 연결 시도 제한 시간: 3초
 * - 클라이언트 연결 요청 대기 시간: 5초
 * - 최초 재연결 대기 시간: 500ms
 * - 최대 재연결 대기 시간: 30초
 */
const REDIS_CONNECT_TIMEOUT = 3000;
const REDIS_CONNECTION_WAIT_TIMEOUT = 5000;
const REDIS_RECONNECT_BASE_DELAY = 500;
const REDIS_RECONNECT_MAX_DELAY = 30000;

/**
 * Redis 클라이언트 및 연결 작업 관리 전역 객체
 *
 * - 개발 환경의 Hot Reload 대응
 * - 동일한 서버 프로세스 내부에서 클라이언트 재사용
 * - 동시 연결 요청에 의한 중복 연결 방지
 * - 클라이언트와 연결 Promise의 관리 범위 통일
 *
 * 서로 다른 서버 프로세스 간에는
 * 전역 객체가 공유되지 않습니다.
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
 *
 * 기존 클라이언트가 존재하는 경우 재사용합니다.
 */
const redis =
    globalForRedis.redis ??
    createClient({
        url: redisUrl,

        socket: {
            /**
             * 개별 연결 시도 제한 시간
             *
             * 하나의 Redis 서버 연결 시도에 대해
             * 최대 3초까지 대기합니다.
             *
             * 전체 재연결 작업의 제한 시간이 아닌
             * 개별 연결 시도에 대한 제한 시간입니다.
             */
            connectTimeout: REDIS_CONNECT_TIMEOUT,

            /**
             * Redis 자동 재연결 정책
             *
             * Redis 서버 장애 또는 연결 종료 시
             * 자동 재연결을 수행합니다.
             *
             * 재연결 횟수를 제한하지 않으므로
             * 장시간 Redis 서버가 중단되더라도
             * 서버 복구 이후 자동 연결이 가능합니다.
             *
             * 지수 백오프(Exponential Backoff)를 적용하여
             * 연결 실패 횟수가 증가할수록
             * 다음 재연결까지의 대기 시간을 증가시킵니다.
             *
             * - 최초 재연결: 500ms
             * - 이후 재연결: 1초, 2초, 4초, 8초, 16초
             * - 최대 재연결 대기 시간: 30초
             *
             * 재연결 대기 시간을 제한하여
             * 과도한 연결 시도를 방지합니다.
             *
             * API 요청의 연결 대기 시간은
             * withTimeout()을 통해 별도로 관리합니다.
             */
            reconnectStrategy: (retries) => {
                return Math.min(
                    REDIS_RECONNECT_BASE_DELAY *
                    Math.pow(2, Math.min(retries, 6)),
                    REDIS_RECONNECT_MAX_DELAY
                );
            },
        },

        /**
         * 오프라인 명령어 대기열 비활성화
         *
         * Redis 서버에 연결되지 않은 상태에서
         * 명령어를 대기열에 저장하지 않습니다.
         *
         * Redis 장애 중 발생한 명령어가
         * 서버 복구 이후 지연 실행되는 것을 방지합니다.
         *
         * Redis Pub/Sub 이벤트는 실시간 알림 용도로
         * 사용하므로 과거 이벤트를 누적하지 않습니다.
         *
         * 이벤트 누락은 클라이언트의 사용자 정보
         * 재조회 및 재연결 처리를 통해 보완합니다.
         */
        disableOfflineQueue: true,
    });

/**
 * Redis 연결 상태 및 오류 이벤트 처리
 *
 * 최초 클라이언트 생성 시에만
 * 이벤트 리스너를 등록합니다.
 *
 * Hot Reload 또는 모듈 재사용으로 인한
 * 이벤트 리스너 중복 등록을 방지합니다.
 */
if (!globalForRedis.redis) {
    /**
     * Redis 연결 시작
     */
    redis.on("connect", () => {
        logInfrastructure("redis.command.connect", "info", "[Redis] 서버 연결 중", { module: "REDIS" });
    });

    /**
     * Redis 연결 완료 및 명령어 실행 가능
     *
     * 최초 연결뿐만 아니라 자동 재연결 이후에도
     * ready 이벤트가 발생합니다.
     */
    redis.on("ready", () => {
        logInfrastructure("redis.command.ready", "info", "[Redis] 서버 연결 완료", { module: "REDIS" });
    });

    /**
     * Redis 자동 재연결 시도
     */
    redis.on("reconnecting", () => {
        logInfrastructure("redis.command.reconnecting", "warn", "[Redis] 서버 재연결 시도", { module: "REDIS" });
    });

    /**
     * Redis 연결 오류
     *
     * 오류 발생 내용을 서버 로그에 기록합니다.
     */
    redis.on("error", (error) => {
        logInfrastructure("redis.command.error", "error", "[Redis] 연결 오류", { module: "REDIS" }, error);
    });

    /**
     * Redis 연결 종료
     */
    redis.on("end", () => {
        logInfrastructure("redis.command.end", "info", "[Redis] 서버 연결 종료", { module: "REDIS" });
    });
}

/**
 * Redis 클라이언트 전역 저장
 *
 * 개발 환경과 운영 환경에서 동일한 방식으로
 * Redis 클라이언트를 관리합니다.
 *
 * 연결 Promise와 Redis 클라이언트가
 * 동일한 서버 프로세스 내부에서 관리되도록 합니다.
 */
globalForRedis.redis = redis;

/**
 * Promise 실행 결과 대기 시간 제한
 *
 * Promise.race()를 사용하여 원본 Promise와
 * 타임아웃 Promise 중 먼저 완료되는 결과를 반환합니다.
 *
 * 제한 시간 내에 원본 Promise가 완료되지 않으면
 * 타임아웃 오류를 발생시킵니다.
 *
 * Promise.race()는 원본 Promise 자체를
 * 취소하지 않습니다.
 *
 * 따라서 Redis 연결 요청의 대기 시간이 초과되더라도
 * 기존 Redis 자동 재연결 작업은 계속 진행됩니다.
 *
 * 타이머는 Promise 완료 여부와 관계없이
 * finally에서 정리합니다.
 *
 * @param promise 실행 결과를 기다릴 Promise
 * @param timeoutMs 최대 대기 시간(ms)
 * @returns 원본 Promise 실행 결과
 */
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
                    reject(
                        new Error("Redis 요청 대기 시간 초과")
                    );
                }, timeoutMs);
            }),
        ]);
    } finally {
        /**
         * 타이머 리소스 정리
         */
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

/**
 * Redis 클라이언트 연결 및 반환
 *
 * - 연결 완료 상태에서는 기존 클라이언트 반환
 * - 최초 연결 요청 시 Redis 연결 시작
 * - 동시 연결 요청은 기존 연결 Promise 재사용
 * - 연결 요청 대기 시간 제한
 * - 자동 재연결 중인 클라이언트 중복 연결 방지
 * - 명령어 실행이 가능한 상태에서만 반환
 *
 * Redis 연결 상태는 isOpen과 isReady를
 * 구분하여 확인합니다.
 *
 * isOpen:
 * 클라이언트 연결이 시작되어 열린 상태인지 확인합니다.
 * 자동 재연결 중에도 true일 수 있습니다.
 *
 * isReady:
 * Redis 명령어를 실행할 수 있는 상태인지 확인합니다.
 *
 * @returns 명령어 실행이 가능한 Redis 클라이언트
 */
export async function getRedisClient(): Promise<RedisClient> {
    /**
     * Redis 연결 완료 상태 확인
     *
     * 이미 명령어 실행이 가능한 경우
     * 추가 연결 작업 없이 반환합니다.
     */
    if (redis.isReady) {
        return redis;
    }

    /**
     * Redis 연결 시작
     *
     * 기존 연결 Promise가 존재하지 않고
     * Redis 클라이언트가 열려 있지 않은 경우에만
     * 새로운 연결 작업을 시작합니다.
     *
     * 자동 재연결 중인 클라이언트에 대해
     * connect()를 중복 호출하지 않습니다.
     */
    if (!globalForRedis.redisConnectionPromise && !redis.isOpen) {
        globalForRedis.redisConnectionPromise =
            redis.connect().finally(() => {
                /**
                 * 연결 작업 종료 후 Promise 정리
                 *
                 * 개별 요청의 대기 시간이 초과되더라도
                 * 실제 연결 작업이 완료되기 전까지는
                 * 기존 연결 Promise를 유지합니다.
                 */
                globalForRedis.redisConnectionPromise = null;
            });
    }

    /**
     * 기존 Redis 연결 작업 대기
     *
     * 여러 요청에서 동시에 Redis 연결을 요청하더라도
     * 동일한 연결 Promise를 사용합니다.
     *
     * 개별 요청은 최대 5초까지만 대기합니다.
     *
     * 제한 시간이 초과되더라도 Redis 클라이언트의
     * 자동 재연결 작업은 중단하지 않습니다.
     */
    if (globalForRedis.redisConnectionPromise) {
        await withTimeout(
            globalForRedis.redisConnectionPromise,
            REDIS_CONNECTION_WAIT_TIMEOUT
        );
    }

    /**
     * Redis 명령어 실행 가능 여부 최종 확인
     *
     * 최초 연결 작업이 종료된 이후 발생한
     * 자동 재연결 상황에서는 연결 Promise가
     * 존재하지 않을 수 있습니다.
     *
     * 이 경우 isReady가 false이면 즉시 오류를 반환하여
     * 업무 요청이 Redis 서버 복구를 기다리며
     * 불필요하게 지연되는 것을 방지합니다.
     */
    if (!redis.isReady) {
        throw new Error("Redis 서버에 연결할 수 없습니다.");
    }

    /**
     * Redis 클라이언트 반환
     */
    return redis;
}