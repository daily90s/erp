import {
    ERP_EVENT_CHANNEL,
    ERP_EVENT_TYPES,
    type ErpEvent,
    type ErpEventTarget,
} from "@/lib/events/types";

import {
    getRedisSubscriber,
    isRedisSubscriberReady,
    publishRedisMessage,
    subscribeRedisChannel,
} from "@/lib/redis/pubsub";

import {
    broadcastSseEvent,
    sendSseEventToUser,
    invalidateSseUserConnections,
} from "@/lib/events/sse";

import { runWithoutRequestContext } from "@/lib/logging/request-context";
import { logInfrastructure } from "@/lib/logging/infrastructure-logger";
import { logger } from "@/lib/logging/logger";

/**
 * ERP 이벤트 구독 관리 설정
 *
 * 최초 구독 실패 또는 구독 연결 종료 시
 * 구독 초기화를 다시 시도하기 위한 대기 시간입니다.
 *
 * Redis 클라이언트 자체의 자동 재연결 정책과
 * ERP 이벤트 채널 구독 초기화 정책은
 * 별도로 관리합니다.
 */
const ERP_EVENT_SUBSCRIPTION_RETRY_DELAY = 5000;

/**
 * ERP 이벤트 구독 관리 객체
 *
 * - Hot Reload 대응
 * - Redis 채널 중복 구독 방지
 * - 동시 구독 초기화 요청 방지
 * - 구독 초기화 재시도 타이머 중복 생성 방지
 * - 구독 클라이언트 상태 리스너 중복 등록 방지
 * - Redis 연결 장애 및 복구 상태 관리
 *
 * 서버 프로세스별로 독립적으로 관리합니다.
 */
const globalForEvents = globalThis as unknown as {
    erpEventSubscribed: boolean | undefined;

    erpEventSubscriptionPromise:
        | Promise<void>
        | null
        | undefined;

    erpEventSubscriptionRetryTimer:
        | ReturnType<typeof setTimeout>
        | null
        | undefined;

    erpEventSubscriberListenersRegistered:
        | boolean
        | undefined;

    erpEventRecoveryRequired:
        | boolean
        | undefined;
};

/**
 * 객체 여부 확인
 */
function isRecord(
    value: unknown
): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
    );
}

/**
 * 유효한 사용자 ID 여부 확인
 */
function isValidUserId(
    value: unknown
): value is number {
    return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value > 0
    );
}

/**
 * 유효한 인증 버전 여부 확인
 *
 * MySQL INT 컬럼의 범위와
 * JWT 및 SSE 인증 버전 검증 기준을
 * 동일하게 적용합니다.
 */
function isValidAuthVersion(
    value: unknown
): value is number {
    return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value >= 0 &&
        value <= 2147483647
    );
}

/**
 * ERP 이벤트 전달 대상 검증
 */
function isValidEventTarget(
    target: unknown
): target is ErpEventTarget {
    if (!isRecord(target)) {
        return false;
    }

    // 전체 사용자 대상
    if (target.scope === "ALL") {
        return true;
    }

    // 특정 사용자 대상
    if (target.scope === "USERS") {
        return (
            Array.isArray(target.userIds) &&
            target.userIds.length > 0 &&
            target.userIds.every(isValidUserId)
        );
    }

    return false;
}

/**
 * Redis에서 수신한 ERP 이벤트 메시지 검증
 *
 * TypeScript 타입은 런타임에 존재하지 않으므로
 * 외부에서 수신한 JSON 데이터는 별도로 검증한다.
 */
function isValidErpEvent(
    value: unknown
): value is ErpEvent {
    if (!isRecord(value)) {
        return false;
    }

    // 이벤트 전달 대상 검증
    if (!isValidEventTarget(value.target)) {
        return false;
    }

    // 이벤트 데이터 객체 검증
    if (!isRecord(value.data)) {
        return false;
    }

    // 이벤트 유형별 데이터 검증
    switch (value.type) {
        case ERP_EVENT_TYPES.PERMISSION_CHANGED:
        case ERP_EVENT_TYPES.SCHEDULE_CHANGED:
            return (
                typeof value.data.changedAt === "string" &&
                Number.isFinite(
                    Date.parse(value.data.changedAt)
                )
            );

        case ERP_EVENT_TYPES.NOTIFICATION_CHANGED:
            // 일반 변경은 지정된 사용자에게만 전달한다.
            // RESYNC는 실제 본문이 없는 재조회 신호이므로 전체 전달도 허용한다.
            return (
                typeof value.data.changedAt === "string" &&
                Number.isFinite(Date.parse(value.data.changedAt)) &&
                (
                    (value.data.action === "RESYNC") ||
                    (
                        value.target.scope === "USERS" &&
                        (
                            value.data.action === "READ" ||
                            (
                                value.data.action === "CREATED" &&
                                isValidUserId(value.data.notificationId)
                            )
                        )
                    )
                )
            );

        /**
         * 인증 무효화 이벤트 검증
         *
         * 인증 버전은 사용자별로 관리되므로
         * 반드시 특정 사용자 한 명을 대상으로
         * 이벤트를 발행해야 합니다.
         *
         * 전체 사용자 또는 여러 사용자를 대상으로
         * 동일한 인증 버전을 적용하는 것을 방지합니다.
         */
        case ERP_EVENT_TYPES.AUTH_INVALIDATED:
            return (
                value.target.scope === "USERS" &&
                value.target.userIds.length === 1 &&
                isValidAuthVersion(
                    value.data.authVersion
                ) &&
                typeof value.data.changedAt === "string" &&
                Number.isFinite(
                    Date.parse(value.data.changedAt)
                )
            );

        default:
            return false;
    }
}

/**
 * Redis ERP 이벤트 수신 및 SSE 전달
 *
 * Redis에서 수신한 메시지를 검증한 후
 * 현재 서버에 연결된 SSE 사용자에게 전달한다.
 *
 * 인증 무효화 이벤트는 일반 이벤트 전달과
 * 별도로 처리하여 이전 인증 버전의
 * SSE 연결만 선택적으로 종료합니다.
 */
function handleErpEvent(
    message: string,
    channel: string
): void {
    // ERP 이벤트 채널 여부 확인
    if (channel !== ERP_EVENT_CHANNEL) {
        return;
    }

    try {
        // Redis JSON 메시지 변환
        const parsed: unknown = JSON.parse(message);

        // ERP 이벤트 유효성 검사
        if (!isValidErpEvent(parsed)) {
            logInfrastructure("events.invalidMessage", "warn", "[ERP Events] 유효하지 않은 이벤트 메시지", { module: "EVENTS" });

            return;
        }

        /**
         * 인증 무효화 이벤트 처리
         *
         * 일반 SSE 이벤트 전달 방식으로 처리하지 않고
         * 인증 버전 기반 연결 무효화 함수를 사용합니다.
         *
         * 이전 인증 버전의 SSE 연결에는
         * 인증 무효화 이벤트를 전달한 후 종료하며,
         * 새로운 인증 버전의 연결은 유지합니다.
         */
        if (
            parsed.type === ERP_EVENT_TYPES.AUTH_INVALIDATED
        ) {
            /**
             * 인증 무효화 이벤트 전달 대상 재확인
             *
             * 런타임 검증에서 이미 특정 사용자 한 명으로
             * 제한하였으나 TypeScript 타입 좁히기 및
             * 방어적인 처리를 위해 다시 확인합니다.
             */
            if (
                parsed.target.scope !== "USERS" ||
                parsed.target.userIds.length !== 1
            ) {
                return;
            }

            const userId = parsed.target.userIds[0];

            if (!isValidUserId(userId)) {
                return;
            }

            /**
             * 현재 서버에 연결된 이전 인증 버전의
             * SSE 연결만 선택적으로 무효화합니다.
             */
            invalidateSseUserConnections(
                userId,
                parsed.data
            );

            /**
             * 일반 이벤트 전달 로직으로 이어지지 않도록
             * 인증 무효화 이벤트 처리를 종료합니다.
             */
            return;
        }

        // 브라우저에 전달할 SSE 이벤트 생성
        const sseEvent = {
            type: parsed.type,
            data: parsed.data,
        };

        // 전체 사용자 대상 이벤트
        if (parsed.target.scope === "ALL") {
            broadcastSseEvent(sseEvent);

            return;
        }

        // 중복 사용자 ID 제거
        const userIds = new Set(
            parsed.target.userIds
        );

        // 특정 사용자 대상 이벤트
        for (const userId of userIds) {
            sendSseEventToUser(
                userId,
                sseEvent
            );
        }

    } catch (error) {
        logInfrastructure("events.handlerError", "error", "[ERP Events] 이벤트 처리 오류", { module: "EVENTS" }, error);
    }
}

/**
 * Redis 구독 초기화 재시도 타이머 정리
 *
 * 구독 초기화가 정상적으로 완료되거나
 * 새로운 초기화 작업이 시작되는 경우
 * 기존에 예약된 재시도 타이머를 제거합니다.
 *
 * 불필요한 구독 초기화 요청 및
 * 타이머 중복 실행을 방지합니다.
 */
function clearErpEventSubscriptionRetry(): void {
    const timer =
        globalForEvents.erpEventSubscriptionRetryTimer;

    if (timer !== undefined && timer !== null) {
        clearTimeout(timer);
    }

    globalForEvents.erpEventSubscriptionRetryTimer =
        null;
}

/**
 * Redis 구독 초기화 재시도 예약
 *
 * 최초 구독 초기화에 실패한 경우
 * 새로운 SSE 연결 요청이 발생하지 않더라도
 * 일정 시간 이후 구독 초기화를 다시 시도합니다.
 *
 * 이미 재시도 타이머가 존재하는 경우
 * 추가 타이머를 생성하지 않습니다.
 *
 * Redis 클라이언트의 자동 재연결과
 * ERP 이벤트 채널의 최초 구독은
 * 서로 다른 작업이므로 별도로 관리합니다.
 */
function scheduleErpEventSubscriptionRetry(): void {
    /**
     * 기존 재시도 타이머 확인
     */
    if (
        globalForEvents.erpEventSubscriptionRetryTimer
    ) {
        return;
    }

    /**
     * 구독 초기화 재시도 예약
     */
    const timer = setTimeout(() => {
        /**
         * 현재 재시도 타이머 상태 초기화
         *
         * 이후 초기화에 다시 실패하는 경우
         * 새로운 재시도 타이머를 생성할 수 있도록
         * 기존 타이머 정보를 제거합니다.
         */
        globalForEvents.erpEventSubscriptionRetryTimer =
            null;

        /**
         * ERP 이벤트 채널 구독 초기화 재시도
         *
         * 초기화 실패는 initialize 함수 내부에서
         * 기록하고 다음 재시도를 예약합니다.
         *
         * catch를 사용하여 처리되지 않은
         * Promise rejection 발생을 방지합니다.
         */
        void initializeErpEventSubscriber().catch(() => {
            // 초기화 함수 내부에서 오류 처리
        });

    }, ERP_EVENT_SUBSCRIPTION_RETRY_DELAY);

    /**
     * 재시도 타이머 전역 저장
     */
    globalForEvents.erpEventSubscriptionRetryTimer =
        timer;

    /**
     * Node.js 프로세스 종료 방해 방지
     *
     * 재시도 타이머만 남아 있는 경우
     * 해당 타이머 때문에 Node.js 프로세스가
     * 계속 유지되지 않도록 처리합니다.
     */
    timer.unref();
}

/**
 * Redis 구독 복구 이후 사용자 권한 갱신
 *
 * Redis Pub/Sub은 메시지를 저장하지 않으므로
 * 연결 장애 중 발생한 이벤트는
 * 서버 복구 이후 자동으로 재전송되지 않습니다.
 *
 * 따라서 구독 연결이 복구된 경우
 * 현재 서버에 연결된 모든 SSE 사용자에게
 * 기존 권한 변경 이벤트를 전달합니다.
 *
 * 브라우저는 AuthProvider를 통해
 * 현재 사용자 정보 및 최신 유효 권한을
 * MySQL 기준으로 다시 조회합니다.
 *
 * 사용자 정보 조회 과정에서 인증 버전도
 * 함께 검증하므로 Redis 연결 장애 중 누락된
 * 인증 무효화 이벤트를 보완할 수 있습니다.
 *
 * Redis에 이벤트를 다시 발행하지 않고
 * 현재 서버의 SSE 연결에 직접 전달합니다.
 *
 * 여러 서버 프로세스가 존재하는 경우
 * 각 서버가 자신의 SSE 사용자만 갱신하므로
 * 불필요한 Redis 이벤트 재발행을 방지합니다.
 */
function refreshUsersAfterSubscriptionRecovery(): void {
    /**
     * 권한 갱신 필요 여부 확인
     */
    if (!globalForEvents.erpEventRecoveryRequired) {
        return;
    }

    /**
     * ERP 이벤트 채널 구독 완료 여부 확인
     *
     * 최초 구독이 아직 완료되지 않은 경우에는
     * 구독 완료 이후 권한 갱신을 수행합니다.
     */
    if (!globalForEvents.erpEventSubscribed) {
        return;
    }

    /**
     * Redis 구독 연결 상태 확인
     */
    if (!isRedisSubscriberReady()) {
        return;
    }

    /**
     * 현재 서버에 연결된 모든 SSE 사용자에게
     * 권한 변경 이벤트 전달
     *
     * 실제 권한 정보는 전달하지 않으며
     * 사용자 정보 재조회에 필요한
     * 변경 알림만 전달합니다.
     */
    broadcastSseEvent({
        type: ERP_EVENT_TYPES.PERMISSION_CHANGED,
        data: {
            changedAt: new Date().toISOString(),
        },
    });

    /**
     * Redis 연결 장애 중 누락된 일정 변경 사항 복구
     *
     * 현재 서버에 연결된 SSE 사용자에게
     * 일정 재조회 알림만 전달한다.
     */
    broadcastSseEvent({
        type: ERP_EVENT_TYPES.SCHEDULE_CHANGED,
        data: {
            changedAt: new Date().toISOString(),
        },
    });

    // Redis 장애 중 누락된 알림은 MySQL에서 다시 조회한다.
    broadcastSseEvent({
        type: ERP_EVENT_TYPES.NOTIFICATION_CHANGED,
        data: {
            action: "RESYNC",
            changedAt: new Date().toISOString(),
        },
    });

    /**
     * 권한 갱신 요청 완료 상태 처리
     *
     * 동일한 Redis 복구 상황에서
     * 중복 갱신 이벤트가 발생하지 않도록 합니다.
     */
    globalForEvents.erpEventRecoveryRequired =
        false;

    logInfrastructure("events.recovery", "info", "[ERP Events] Redis 구독 복구 이후 사용자 권한 갱신 요청 완료", { module: "EVENTS" });
}

/**
 * Redis 구독 클라이언트 상태 리스너 등록
 *
 * Redis 연결 장애 및 복구 상황을 감지하여
 * ERP 이벤트 구독 상태를 관리합니다.
 *
 * 구독 클라이언트는 서버 프로세스 내부에서
 * 재사용되므로 상태 리스너도 한 번만 등록합니다.
 *
 * Hot Reload 또는 동시 초기화 요청으로 인한
 * 이벤트 리스너 중복 등록을 방지합니다.
 */
async function registerErpEventSubscriberListeners():
    Promise<void> {

    /**
     * 기존 상태 리스너 등록 여부 확인
     */
    if (
        globalForEvents.erpEventSubscriberListenersRegistered
    ) {
        return;
    }

    /**
     * Redis 구독 전용 클라이언트 조회
     */
    const subscriber = await getRedisSubscriber();

    /**
     * 비동기 연결 작업 이후 등록 여부 재확인
     *
     * 다른 초기화 작업에서 먼저 리스너를
     * 등록한 경우 중복 등록하지 않습니다.
     */
    if (
        globalForEvents.erpEventSubscriberListenersRegistered
    ) {
        return;
    }

    /**
     * Redis 구독 연결 장애 감지
     *
     * 자동 재연결 중에는 기존 구독 정보를
     * node-redis 클라이언트가 관리합니다.
     *
     * 따라서 자동 재연결이 시작되었다는 이유로
     * ERP 이벤트 채널을 다시 구독하지 않습니다.
     *
     * 연결 장애 중 이벤트가 누락되었을 가능성이
     * 있으므로 사용자 권한 갱신 필요 상태만 기록합니다.
     */
    subscriber.on("reconnecting", () => {
        globalForEvents.erpEventRecoveryRequired =
            true;
    });

    /**
     * Redis 구독 연결 복구 감지
     *
     * node-redis의 자동 재연결 및 기존 구독
     * 복구 기능을 활용합니다.
     *
     * 기존 구독이 정상적으로 등록되어 있는 경우
     * 현재 서버의 SSE 사용자에게 권한 갱신을
     * 요청합니다.
     *
     * 최초 구독이 완료되지 않았거나
     * 기존 연결이 완전히 종료된 경우에는
     * ERP 이벤트 채널 구독 초기화를 다시 수행합니다.
     */
    subscriber.on("ready", () => {
        if (!globalForEvents.erpEventSubscribed) {
            void initializeErpEventSubscriber().catch(() => {
                // 초기화 함수 내부에서 오류 처리
            });

            return;
        }

        refreshUsersAfterSubscriptionRecovery();
    });

    /**
     * Redis 구독 연결 완전 종료 감지
     *
     * 자동 재연결 중인 상태와
     * 클라이언트 연결이 완전히 종료된 상태를
     * 구분하여 처리합니다.
     *
     * 연결이 완전히 종료된 경우에는
     * 기존 구독 완료 상태를 초기화하고
     * 구독 초기화 재시도를 예약합니다.
     */
    subscriber.on("end", () => {
        globalForEvents.erpEventSubscribed =
            false;

        globalForEvents.erpEventRecoveryRequired =
            true;

        scheduleErpEventSubscriptionRetry();
    });

    /**
     * 상태 리스너 등록 완료
     */
    globalForEvents.erpEventSubscriberListenersRegistered =
        true;
}

/**
 * ERP 이벤트 Redis 채널 구독 초기화
 *
 * - 서버 프로세스별 단일 구독 관리
 * - 동시 초기화 요청 시 기존 Promise 재사용
 * - Redis 구독 연결 상태 리스너 등록
 * - 최초 구독 실패 시 자동 재시도
 * - 구독 연결 완전 종료 시 재초기화
 * - Redis 구독 복구 이후 사용자 권한 갱신
 *
 * 일반적인 Redis 자동 재연결 과정에서는
 * node-redis의 기존 채널 구독 복구 기능을
 * 사용합니다.
 *
 * 최초 구독 실패 또는 연결 완전 종료 시에는
 * ERP 이벤트 채널 구독 초기화를 별도로 수행합니다.
 */
export async function initializeErpEventSubscriber():
    Promise<void> {

    /**
     * 이미 구독이 완료된 경우
     *
     * 자동 재연결 중에는 node-redis가
     * 기존 구독 복구를 담당하므로
     * 채널을 중복 구독하지 않습니다.
     */
    if (globalForEvents.erpEventSubscribed) {
        return;
    }

    /**
     * 구독 초기화가 진행 중이지 않은 경우
     */
    if (!globalForEvents.erpEventSubscriptionPromise) {
        /**
         * 기존에 예약된 재시도 타이머 정리
         */
        clearErpEventSubscriptionRetry();

        globalForEvents.erpEventSubscriptionPromise =
            (async () => {
                /**
                 * Redis 구독 연결 상태 리스너 등록
                 */
                await registerErpEventSubscriberListeners();

                /**
                 * ERP 이벤트 Redis 채널 구독
                 */
                await subscribeRedisChannel(
                    ERP_EVENT_CHANNEL,
                    (message, channel) => runWithoutRequestContext(() => handleErpEvent(message, channel))
                );

                /**
                 * 구독 완료 상태 저장
                 */
                globalForEvents.erpEventSubscribed =
                    true;

                /**
                 * 기존 구독 재시도 타이머 정리
                 */
                clearErpEventSubscriptionRetry();

                logInfrastructure("events.subscribeReady", "info", "[ERP Events] Redis 이벤트 채널 구독 완료", { module: "EVENTS" });

                /**
                 * 최초 구독 실패 또는 연결 종료 이후
                 * 구독이 복구된 경우 사용자 권한 갱신
                 */
                refreshUsersAfterSubscriptionRecovery();

            })().catch((error) => {
                /**
                 * 구독 초기화 실패 상태 처리
                 */
                globalForEvents.erpEventSubscribed =
                    false;

                /**
                 * 구독 실패 중 이벤트가 누락되었을
                 * 가능성이 있으므로 권한 갱신 필요
                 * 상태로 변경합니다.
                 */
                globalForEvents.erpEventRecoveryRequired =
                    true;

                logInfrastructure("events.subscribeError", "error", "[ERP Events] Redis 이벤트 채널 구독 실패", { module: "EVENTS" }, error);

                /**
                 * 일정 시간 이후 구독 초기화 재시도
                 */
                scheduleErpEventSubscriptionRetry();

                /**
                 * 현재 초기화 요청에는 오류 전달
                 *
                 * SSE API에서 기존 초기화 실패
                 * 처리 정책을 유지할 수 있도록 합니다.
                 */
                throw error;

            }).finally(() => {
                /**
                 * 구독 초기화 작업 종료 후
                 * 연결 Promise 정리
                 */
                globalForEvents.erpEventSubscriptionPromise =
                    null;
            });
    }

    /**
     * 진행 중인 구독 초기화 완료 대기
     */
    await globalForEvents.erpEventSubscriptionPromise;
}

/**
 * ERP 실시간 이벤트 발행
 *
 * DB 트랜잭션이 정상적으로 완료된 이후 호출한다.
 *
 * @param event 발행할 ERP 이벤트
 * @returns 이벤트를 수신한 Redis 구독 클라이언트 수
 */
export async function publishErpEvent(
    event: ErpEvent
): Promise<number> {
    // 이벤트 유효성 검사
    if (!isValidErpEvent(event)) {
        throw new Error(
            "유효하지 않은 ERP 이벤트입니다."
        );
    }

    // Redis 이벤트 발행
    const receiverCount = await publishRedisMessage(
        ERP_EVENT_CHANNEL,
        JSON.stringify(event)
    );

    // 이벤트 유형만 남기고 수신자 목록 및 데이터 본문은 기록하지 않습니다.
    logger.debug("ERP 이벤트 발행 완료", {
        module: "EVENTS",
        operation: event.type,
    });

    return receiverCount;
}

/**
 * 권한 변경 이벤트 발행
 *
 * 특정 사용자 또는 전체 사용자에게
 * 권한 변경 사실을 전달한다.
 *
 * 실제 권한 데이터는 전달하지 않는다.
 */
export async function publishPermissionChangedEvent(
    target: ErpEventTarget
): Promise<void> {

    // 특정 사용자 대상 이벤트인 경우
    if (target.scope === "USERS") {
        // 중복 사용자 ID 제거
        const userIds = [
            ...new Set(target.userIds),
        ];

        // 영향을 받는 사용자가 없는 경우
        if (userIds.length === 0) {
            return;
        }

        target = {
            scope: "USERS",
            userIds,
        };
    }

    try {
        await publishErpEvent({
            type: ERP_EVENT_TYPES.PERMISSION_CHANGED,
            target,
            data: {
                changedAt: new Date().toISOString(),
            },
        });

    } catch (error) {
        /**
         * Redis 이벤트 발행 실패가
         * 이미 완료된 DB 변경 작업의 실패로
         * 이어지지 않도록 처리한다.
         */
        logger.error("[ERP Events] 권한 변경 이벤트 발행 실패", error, { module: "EVENTS" });
    }
}

/**
 * 일정 변경 이벤트 발행
 *
 * DB 트랜잭션이 정상적으로 완료된 이후 호출한다.
 *
 * 실제 일정 데이터는 전달하지 않고
 * 일정 변경 사실만 전달한다.
 */
export async function publishScheduleChangedEvent(
    target: ErpEventTarget
): Promise<void> {

    if (target.scope === "USERS") {

        const userIds = [
            ...new Set(target.userIds),
        ];

        if (userIds.length === 0) {
            return;
        }

        target = {
            scope: "USERS",
            userIds,
        };
    }

    try {
        await publishErpEvent({
            type: ERP_EVENT_TYPES.SCHEDULE_CHANGED,
            target,
            data: {
                changedAt: new Date().toISOString(),
            },
        });

    } catch (error) {

        /**
         * 이벤트 발행 실패가 이미 완료된
         * DB 변경 작업의 실패로 이어지지 않도록 한다.
         */
        logger.error("[ERP Events] 일정 변경 이벤트 발행 실패", error, { module: "EVENTS" });
    }
}

/**
 * 인증 무효화 이벤트 발행
 *
 * 비밀번호 변경, 비밀번호 초기화 및
 * 계정 비활성화 등으로 인증 버전이 증가한 경우
 * 해당 사용자의 기존 인증을 무효화합니다.
 *
 * 반드시 DB 변경 작업이 정상적으로
 * 커밋된 이후 호출해야 합니다.
 *
 * 인증 버전은 사용자별로 관리되므로
 * 특정 사용자 한 명을 대상으로 발행합니다.
 *
 * 현재 서버의 SSE 연결 무효화와
 * Redis 이벤트 발행의 예외 처리를 분리하여
 * 한쪽 작업의 실패가 다른 작업의 실행에
 * 영향을 주지 않도록 합니다.
 *
 * @param userId 인증 무효화 대상 사용자 ID
 * @param authVersion DB에 저장된 새로운 인증 버전
 */
export async function publishAuthInvalidatedEvent(
    userId: number,
    authVersion: number
): Promise<void> {

    /**
     * 이벤트 발행 전 사용자 ID 및 인증 버전 검증
     *
     * 유효하지 않은 사용자 ID 또는 인증 버전으로
     * SSE 연결 무효화 및 Redis 이벤트 발행이
     * 수행되지 않도록 합니다.
     */
    if (
        !isValidUserId(userId) ||
        !isValidAuthVersion(authVersion)
    ) {
        logger.error("[ERP Events] 유효하지 않은 인증 무효화 대상입니다.", undefined, { module: "EVENTS" });

        return;
    }

    /**
     * 인증 무효화 이벤트 데이터 생성
     *
     * 현재 서버의 SSE 연결 무효화 및
     * Redis 이벤트 발행에 동일한 데이터를 사용합니다.
     */
    const data = {
        authVersion,
        changedAt: new Date().toISOString(),
    };

    try {
        /**
         * 현재 서버의 SSE 연결 우선 무효화
         *
         * Redis 연결 장애 또는 이벤트 발행 실패가
         * 발생하더라도 현재 서버에 연결된
         * 이전 인증 버전의 SSE는 즉시 종료합니다.
         *
         * 새로운 인증 버전의 SSE 연결은 유지합니다.
         */
        invalidateSseUserConnections(
            userId,
            data
        );

    } catch (error) {
        /**
         * 현재 서버의 SSE 연결 무효화 실패 처리
         *
         * 로컬 SSE 연결 무효화에 실패하더라도
         * 다른 서버의 SSE 연결을 무효화할 수 있도록
         * Redis 이벤트 발행은 계속 수행합니다.
         */
        logger.error("[ERP Events] 로컬 SSE 인증 무효화 실패", error, { module: "EVENTS" });
    }

    try {
        /**
         * Redis 인증 무효화 이벤트 발행
         *
         * 다른 서버 프로세스에서도 해당 사용자의
         * 이전 인증 버전 SSE 연결을 종료할 수
         * 있도록 공통 Redis 채널에 발행합니다.
         *
         * 현재 서버가 동일한 이벤트를 다시 수신하더라도
         * 이미 종료된 연결은 존재하지 않으며,
         * 새로운 인증 버전의 연결은 유지됩니다.
         *
         * 로컬 SSE 연결 무효화에 실패한 경우에도
         * Redis 이벤트 수신을 통해 해당 연결의
         * 무효화 처리를 다시 시도할 수 있습니다.
         */
        await publishErpEvent({
            type: ERP_EVENT_TYPES.AUTH_INVALIDATED,
            target: {
                scope: "USERS",
                userIds: [userId],
            },
            data,
        });

    } catch (error) {
        /**
         * Redis 인증 무효화 이벤트 발행 실패 처리
         *
         * Redis 이벤트 발행 실패가
         * 이미 완료된 DB 변경 작업의 실패로
         * 이어지지 않도록 처리합니다.
         *
         * 실제 인증 유효성은 DB의 인증 버전을
         * 기준으로 검증하므로 Redis 장애가
         * 발생하더라도 기존 JWT는 인증에
         * 사용할 수 없습니다.
         *
         * 이벤트를 수신하지 못한 SSE 연결은
         * 주기적인 인증 상태 확인을 통해
         * 기존 인증의 유효성을 다시 확인합니다.
         */
        logger.error("[ERP Events] Redis 인증 무효화 이벤트 발행 실패", error, { module: "EVENTS" });
    }
}

/**
 * 공통 알림 이벤트 발행
 *
 * 알림/읽음 DB 작업이 커밋된 이후 호출한다.
 * Redis 장애가 이미 완료된 DB 저장을 실패로 바꾸지 않는다.
 * Redis 메시지는 500명 단위로 나누어 전송한다.
 */
export async function publishNotificationChangedEvent(
    userIds: readonly number[],
    data: import("@/lib/events/types").NotificationChangedEventData,
): Promise<void> {
    const ids = [...new Set(userIds)];
    for (let offset = 0; offset < ids.length; offset += 500) {
        try {
            await publishErpEvent({
                type: ERP_EVENT_TYPES.NOTIFICATION_CHANGED,
                target: { scope: "USERS", userIds: ids.slice(offset, offset + 500) },
                data,
            });
        } catch (error) {
            logger.error("[ERP Events] 알림 변경 이벤트 발행 실패", error, { module: "EVENTS" });
            // 연결 장애 상태에서 나머지 배치까지 연속 대기하지 않는다.
            // DB에 저장된 알림은 재연결 또는 주기적인 조회로 복구한다.
            return;
        }
    }
}
