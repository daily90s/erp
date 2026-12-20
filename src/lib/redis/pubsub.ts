import { createClient } from "redis";
import { getRedisClient } from "@/lib/redis/client";

import { logInfrastructure } from "@/lib/logging/infrastructure-logger";

/**
 * Redis 구독 클라이언트 타입
 *
 * 구독 전용 클라이언트 생성 함수의
 * 실제 반환 타입을 기준으로 정의합니다.
 *
 * TypeScript의 타입 추론을 활용하여
 * Redis 클라이언트 생성 설정과 반환 타입 간의
 * 불일치가 발생하지 않도록 합니다.
 */
type RedisSubscriber = ReturnType<
    typeof createRedisSubscriber
>;

/**
 * Redis 메시지 수신 리스너 타입
 *
 * - message: Redis 채널에서 수신한 메시지
 * - channel: 메시지를 수신한 Redis 채널
 */
export type RedisMessageListener = (
    message: string,
    channel: string
) => void;

/**
 * Redis Pub/Sub 연결 설정
 *
 * - 개별 연결 시도 제한 시간: 3초
 * - 구독 클라이언트 연결 대기 시간: 5초
 * - 메시지 발행 결과 대기 시간: 3초
 * - 최초 재연결 대기 시간: 500ms
 * - 최대 재연결 대기 시간: 30초
 *
 * 일반 Redis 클라이언트와 동일한
 * 연결 및 재연결 정책을 적용합니다.
 */
const REDIS_CONNECT_TIMEOUT = 3000;
const REDIS_SUBSCRIBER_WAIT_TIMEOUT = 5000;
const REDIS_PUBLISH_WAIT_TIMEOUT = 3000;
const REDIS_RECONNECT_BASE_DELAY = 500;
const REDIS_RECONNECT_MAX_DELAY = 30000;

/**
 * Redis 구독 클라이언트 및 연결 작업 관리
 *
 * - Hot Reload로 인한 중복 생성 방지
 * - 동일한 서버 프로세스 내부에서 클라이언트 재사용
 * - 동시 구독 연결 요청 시 기존 연결 작업 재사용
 * - 일반 Redis 클라이언트와 독립적으로 관리
 *
 * 서로 다른 서버 프로세스 간에는
 * 전역 객체가 공유되지 않습니다.
 */
const globalForRedisPubSub = globalThis as unknown as {
    redisSubscriber: RedisSubscriber | undefined;

    redisSubscriberConnectionPromise:
        | Promise<RedisSubscriber>
        | null
        | undefined;
};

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
 * 따라서 연결 대기 시간이 초과되더라도
 * Redis 클라이언트의 자동 재연결 작업은
 * 계속 진행될 수 있습니다.
 *
 * 메시지 발행 대기 시간이 초과된 경우에도
 * 이미 전송된 명령어의 실행 여부까지
 * 확정할 수 있는 것은 아닙니다.
 *
 * 타이머는 Promise 완료 여부와 관계없이
 * finally에서 정리합니다.
 *
 * @param promise 실행 결과를 기다릴 Promise
 * @param timeoutMs 최대 대기 시간(ms)
 * @param timeoutMessage 타임아웃 오류 메시지
 */
async function withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    timeoutMessage: string
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        return await Promise.race([
            promise,

            new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                    reject(
                        new Error(timeoutMessage)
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
 * Redis 구독 전용 클라이언트 생성
 *
 * 일반 Redis 클라이언트의 연결 완료 여부와
 * 관계없이 구독 전용 클라이언트를 생성합니다.
 *
 * 일반 명령어 및 메시지 발행 연결과
 * 메시지 구독 연결을 독립적으로 관리합니다.
 *
 * Redis 서버가 중단된 상태에서도
 * 구독 클라이언트 자체는 생성할 수 있으며,
 * 이후 자동 재연결 정책에 따라 연결을 시도합니다.
 *
 * 클라이언트 생성과 실제 서버 연결은
 * 별도의 작업으로 구분합니다.
 */
function createRedisSubscriber() {
    /**
     * Redis 연결 환경변수 검증
     */
    const redisUrl = process.env.REDIS_URL;

    if (!redisUrl) {
        throw new Error(
            "REDIS_URL 환경변수가 설정되지 않았습니다."
        );
    }

    /**
     * 구독 전용 Redis 클라이언트 생성
     *
     * 일반 Redis 클라이언트의 연결 상태에
     * 의존하지 않도록 createClient()를 사용합니다.
     */
    const subscriber = createClient({
        url: redisUrl,

        socket: {
            /**
             * 개별 연결 시도 제한 시간
             *
             * 하나의 Redis 서버 연결 시도에 대해
             * 최대 3초까지 대기합니다.
             */
            connectTimeout: REDIS_CONNECT_TIMEOUT,

            /**
             * Redis 구독 연결 자동 재연결 정책
             *
             * 구독 연결은 지속적인 이벤트 수신이
             * 필요하므로 재연결 횟수를 제한하지 않습니다.
             *
             * 일반 Redis 클라이언트와 동일하게
             * 지수 백오프를 적용합니다.
             *
             * - 최초 재연결: 500ms
             * - 이후 재연결: 1초, 2초, 4초, 8초, 16초
             * - 최대 재연결 대기 시간: 30초
             *
             * Redis 서버가 장시간 중단되더라도
             * 서버 복구 이후 자동 연결을 시도합니다.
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
         * 새로운 명령어를 대기열에 저장하지 않습니다.
         */
        disableOfflineQueue: true,
    });

    /**
     * Redis 구독 연결 상태 및 오류 이벤트 처리
     *
     * 구독 클라이언트 생성 시에만
     * 이벤트 리스너를 등록합니다.
     *
     * 기존 구독 클라이언트를 재사용하는 경우
     * 이벤트 리스너를 중복 등록하지 않습니다.
     */

    /**
     * Redis 구독 연결 시작
     */
    subscriber.on("connect", () => {
        logInfrastructure("redis.subscriber.connect", "info", "[Redis Pub/Sub] 구독 서버 연결 중", { module: "REDIS" });
    });

    /**
     * Redis 구독 연결 완료
     *
     * 최초 연결뿐만 아니라 자동 재연결 이후에도
     * ready 이벤트가 발생합니다.
     */
    subscriber.on("ready", () => {
        logInfrastructure("redis.subscriber.ready", "info", "[Redis Pub/Sub] 구독 서버 연결 완료", { module: "REDIS" });
    });

    /**
     * Redis 구독 서버 자동 재연결 시도
     */
    subscriber.on("reconnecting", () => {
        logInfrastructure("redis.subscriber.reconnecting", "warn", "[Redis Pub/Sub] 구독 서버 재연결 시도", { module: "REDIS" });
    });

    /**
     * Redis 구독 연결 오류
     */
    subscriber.on("error", (error) => {
        logInfrastructure("redis.subscriber.error", "error", "[Redis Pub/Sub] 구독 연결 오류", { module: "REDIS" }, error);
    });

    /**
     * Redis 구독 연결 종료
     */
    subscriber.on("end", () => {
        logInfrastructure("redis.subscriber.end", "info", "[Redis Pub/Sub] 구독 서버 연결 종료", { module: "REDIS" });
    });

    return subscriber;
}

/**
 * Redis 구독 연결 및 반환
 *
 * - 연결 완료 상태에서는 기존 클라이언트 반환
 * - 최초 요청 시 구독 전용 클라이언트 생성
 * - 동시 연결 요청은 기존 연결 Promise 재사용
 * - 구독 연결 요청 대기 시간 제한
 * - 자동 재연결 중인 클라이언트 중복 연결 방지
 * - 명령어 실행이 가능한 상태에서만 반환
 *
 * 개별 요청의 연결 대기 시간이 초과되더라도
 * 실제 Redis 연결 작업은 중단하지 않습니다.
 */
export async function getRedisSubscriber(): Promise<RedisSubscriber> {
    /**
     * 기존 구독 클라이언트 조회
     *
     * 최초 호출 시에만 구독 전용 클라이언트를
     * 생성하고 전역 객체에 저장합니다.
     */
    const subscriber =
        globalForRedisPubSub.redisSubscriber ??
        createRedisSubscriber();

    globalForRedisPubSub.redisSubscriber = subscriber;

    /**
     * 구독 클라이언트 연결 완료 상태 확인
     */
    if (subscriber.isReady) {
        return subscriber;
    }

    /**
     * 구독 클라이언트 연결 시작
     *
     * 기존 연결 Promise가 존재하지 않고
     * 클라이언트가 열려 있지 않은 경우에만
     * 새로운 연결 작업을 시작합니다.
     *
     * 자동 재연결 중인 클라이언트에 대해
     * connect()를 중복 호출하지 않습니다.
     */
    if (
        !globalForRedisPubSub.redisSubscriberConnectionPromise &&
        !subscriber.isOpen
    ) {
        globalForRedisPubSub.redisSubscriberConnectionPromise =
            (async () => {
                /**
                 * Redis 구독 서버 연결
                 */
                await subscriber.connect();

                /**
                 * 명령어 실행 가능 여부 확인
                 */
                if (!subscriber.isReady) {
                    throw new Error(
                        "Redis 구독 서버에 연결할 수 없습니다."
                    );
                }

                return subscriber;
            })().finally(() => {
                /**
                 * 실제 연결 작업 종료 후 Promise 정리
                 *
                 * 개별 요청의 타임아웃 발생 여부와
                 * 관계없이 실제 연결 작업이 완료될 때
                 * 연결 Promise를 정리합니다.
                 */
                globalForRedisPubSub.redisSubscriberConnectionPromise =
                    null;
            });
    }

    /**
     * 기존 구독 연결 작업 대기
     *
     * 동시에 여러 요청이 발생하더라도
     * 동일한 연결 Promise를 사용합니다.
     *
     * 개별 요청은 최대 5초까지만 대기합니다.
     *
     * 제한 시간이 초과되더라도 실제 연결 작업과
     * 자동 재연결 작업은 중단하지 않습니다.
     */
    if (
        globalForRedisPubSub.redisSubscriberConnectionPromise
    ) {
        await withTimeout(
            globalForRedisPubSub.redisSubscriberConnectionPromise,
            REDIS_SUBSCRIBER_WAIT_TIMEOUT,
            "Redis 구독 연결 대기 시간 초과"
        );
    }

    /**
     * Redis 구독 클라이언트 상태 최종 확인
     *
     * 최초 연결 완료 이후 자동 재연결 중인 경우
     * 별도의 연결 Promise가 존재하지 않을 수 있습니다.
     *
     * 명령어 실행이 불가능한 상태에서는
     * 즉시 오류를 반환합니다.
     */
    if (!subscriber.isReady) {
        throw new Error(
            "Redis 구독 서버에 연결할 수 없습니다."
        );
    }

    /**
     * 구독 전용 Redis 클라이언트 반환
     */
    return subscriber;
}

/**
 * Redis 채널에 메시지 발행
 *
 * 기존 일반 Redis 클라이언트를 사용합니다.
 *
 * 일반 Redis 연결 대기 시간과 별도로
 * 메시지 발행 결과의 대기 시간을 제한합니다.
 *
 * Redis 서버가 정상적으로 응답하지 않는 경우
 * 업무 API가 무기한 대기하는 것을 방지합니다.
 *
 * 발행 결과 대기 시간이 초과되더라도
 * 원본 Redis 명령어가 취소되는 것은 아닙니다.
 *
 * 반환값은 Redis에서 해당 메시지를 전달한
 * 구독 클라이언트 수입니다.
 *
 * 실제 브라우저 또는 SSE 연결 수를
 * 의미하는 것은 아닙니다.
 *
 * @param channel 메시지를 발행할 Redis 채널
 * @param message 발행할 메시지
 */
export async function publishRedisMessage(
    channel: string,
    message: string
): Promise<number> {
    /**
     * 일반 Redis 클라이언트 조회
     */
    const redis = await getRedisClient();

    /**
     * Redis 메시지 발행 및 결과 대기 시간 제한
     */
    return withTimeout(
        redis.publish(channel, message),
        REDIS_PUBLISH_WAIT_TIMEOUT,
        "Redis 메시지 발행 대기 시간 초과"
    );
}

/**
 * Redis 채널 구독
 *
 * 일반 Redis 클라이언트와 분리된
 * 구독 전용 클라이언트를 사용합니다.
 *
 * 지정된 채널에서 메시지를 수신하면
 * 전달받은 리스너를 실행합니다.
 *
 * 구독 명령어가 정상적으로 완료된 이후
 * 호출한 함수로 제어권을 반환합니다.
 *
 * @param channel 구독할 Redis 채널
 * @param listener 메시지 수신 리스너
 */
export async function subscribeRedisChannel(
    channel: string,
    listener: RedisMessageListener
): Promise<void> {
    const subscriber = await getRedisSubscriber();

    await subscriber.subscribe(channel, listener);
}

/**
 * Redis 채널 구독 해제
 *
 * 지정된 리스너만 해제하여
 * 다른 구독 리스너에 영향을 주지 않도록 합니다.
 *
 * @param channel 구독을 해제할 Redis 채널
 * @param listener 해제할 메시지 수신 리스너
 */
export async function unsubscribeRedisChannel(
    channel: string,
    listener: RedisMessageListener
): Promise<void> {
    const subscriber = await getRedisSubscriber();

    await subscriber.unsubscribe(channel, listener);
}

/**
 * Redis 구독 클라이언트 연결 상태 확인
 *
 * 기존 구독 클라이언트의 상태만 확인하며,
 * 새로운 클라이언트를 생성하거나
 * 별도의 Redis 연결을 시작하지 않습니다.
 *
 * Redis 구독 연결이 정상적으로 복구되었는지
 * 공통 ERP 이벤트 모듈에서 확인할 때 사용합니다.
 *
 * @returns 구독 클라이언트 명령어 실행 가능 여부
 */
export function isRedisSubscriberReady(): boolean {
    return (
        globalForRedisPubSub.redisSubscriber?.isReady
        ?? false
    );
}