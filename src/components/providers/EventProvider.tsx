"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from "react";

import {
    ERP_EVENT_TYPES,
    type ErpEventType,
    type ErpEventDataMap,
} from "@/lib/events/types";

/**
 * SSE 연결 상태
 */
export type EventConnectionStatus =
    | "DISCONNECTED"
    | "CONNECTING"
    | "CONNECTED"
    | "RECONNECTING";

/**
 * SSE 재연결 설정
 *
 * EventSource가 완전히 종료된 경우에만
 * 직접 재연결 정책을 적용합니다.
 *
 * 일반적인 네트워크 장애로 인한 재연결은
 * EventSource의 기본 자동 재연결 기능을 사용합니다.
 *
 * - 최초 재연결 대기 시간: 1초
 * - 최대 재연결 대기 시간: 30초
 * - 인증 상태 확인 제한 시간: 5초
 */
const SSE_RECONNECT_BASE_DELAY = 1000;
const SSE_RECONNECT_MAX_DELAY = 30000;
const AUTH_CHECK_TIMEOUT = 5000;

/**
 * ERP 이벤트 리스너
 */
type EventListener<K extends ErpEventType> = (
    data: ErpEventDataMap[K]
) => void;

/**
 * 내부 이벤트 리스너
 */
type InternalEventListener = (
    data: unknown
) => void;

/**
 * EventContext 제공 정보
 *
 * connectionStatus:
 * 현재 SSE 연결 상태입니다.
 *
 * connectionVersion:
 * SSE 연결이 성공할 때마다 증가하는 값입니다.
 *
 * 최초 연결 및 재연결 성공 여부를 구분하여
 * 사용자 정보 재조회 등의 작업에 활용합니다.
 *
 * authenticationFailureVersion:
 * SSE 재연결 과정에서 HTTP 401 응답을
 * 확인할 때마다 증가하는 값입니다.
 *
 * AuthProvider에서 인증 상태 재확인 요청을
 * 감지할 수 있도록 사용합니다.
 *
 * DB의 auth_version과는 관계없는
 * 클라이언트 내부 상태입니다.
 *
 * subscribe:
 * ERP 이벤트 리스너 등록 함수입니다.
 */
interface EventContextValue {
    connectionStatus: EventConnectionStatus;

    connectionVersion: number;

    authenticationFailureVersion: number;

    /**
     * 인증 정상화 이후 SSE 연결 복구 요청
     *
     * AuthProvider에서 현재 사용자 인증 상태가
     * 정상으로 확인된 경우 호출합니다.
     */
    resumeConnection: () => void;

    subscribe: <K extends ErpEventType>(
        eventType: K,
        listener: EventListener<K>
    ) => () => void;
}

/**
 * EventProvider Props
 */
interface EventProviderProps {
    children: ReactNode;
}

/**
 * ERP 이벤트 Context
 */
const EventContext =
    createContext<EventContextValue | null>(null);

/**
 * ERP 이벤트 공통 Provider
 *
 * - SSE 연결 생성 및 종료
 * - SSE 연결 상태 관리
 * - SSE 연결 성공 횟수 관리
 * - SSE 재연결 인증 실패 상태 관리
 * - EventSource 기본 자동 재연결
 * - 완전히 종료된 EventSource 재생성
 * - 재연결 전 사용자 인증 상태 확인
 * - ERP 이벤트 수신
 * - 권한 변경 및 인증 무효화 이벤트 처리
 * - 이벤트별 리스너 등록 및 해제
 * - 등록된 리스너에게 이벤트 전달
 * - 연결 종료 시 관련 리소스 정리
 */
export function EventProvider({
                                  children,
                              }: EventProviderProps) {

    /**
     * SSE 연결 상태
     */
    const [
        connectionStatus,
        setConnectionStatus,
    ] = useState<EventConnectionStatus>(
        "DISCONNECTED"
    );

    /**
     * SSE 연결 성공 횟수
     *
     * 최초 연결 및 재연결이 성공할 때마다
     * 값을 증가시킵니다.
     *
     * 연결 상태와 별도로 관리하여
     * 재연결 성공에 따른 후속 작업을
     * 수행할 수 있도록 합니다.
     */
    const [
        connectionVersion,
        setConnectionVersion,
    ] = useState(0);

    /**
     * SSE 재연결 인증 실패 발생 횟수
     *
     * 재연결 전 사용자 인증 상태 확인 과정에서
     * HTTP 401 응답을 확인한 경우 증가시킵니다.
     *
     * AuthProvider에서 해당 값의 변경을 감지하여
     * 현재 사용자 인증 상태를 다시 확인합니다.
     *
     * DB의 인증 버전(auth_version)과는
     * 관계없는 클라이언트 내부 상태입니다.
     */
    const [
        authenticationFailureVersion,
        setAuthenticationFailureVersion,
    ] = useState(0);

    /**
     * 현재 SSE 연결 객체
     *
     * 이전 EventSource에서 발생한 이벤트가
     * 현재 연결 상태에 영향을 주지 않도록
     * 연결 객체를 비교할 때도 사용합니다.
     */
    const eventSourceRef =
        useRef<EventSource | null>(null);

    /**
     * 현재 Effect의 SSE 연결 복구 함수 참조
     *
     * Effect 내부에서 관리하는 인증 실패 상태 및
     * 재연결 함수에 외부에서 접근할 수 있도록 합니다.
     *
     * Effect 종료 시 참조를 제거하여
     * 종료된 연결의 복구 요청을 방지합니다.
     */
    const resumeConnectionRef =
        useRef<(() => void) | null>(null);

    /**
     * 인증 정상화 이후 SSE 연결 복구 요청
     *
     * 현재 활성화된 Effect의 복구 함수를 호출합니다.
     *
     * useCallback을 사용하여 Context를 통해 제공되는
     * 함수의 참조가 렌더링마다 변경되지 않도록 합니다.
     */
    const resumeConnection = useCallback(
        (): void => {
            resumeConnectionRef.current?.();
        },
        []
    );

    /**
     * 이벤트별 리스너 관리 객체
     *
     * Map<
     *     이벤트 유형,
     *     Set<이벤트 리스너>
     * >
     */
    const listenersRef = useRef(
        new Map<
            ErpEventType,
            Set<InternalEventListener>
        >()
    );

    /**
     * ERP 이벤트 리스너 등록
     *
     * @returns 이벤트 리스너 해제 함수
     */
    const subscribe = useCallback(
        <K extends ErpEventType, >(
            eventType: K,
            listener: EventListener<K>
        ): (() => void) => {

            const listeners = listenersRef.current;

            // 이벤트 유형별 리스너 객체 조회
            let eventListeners =
                listeners.get(eventType);

            // 최초 등록인 경우 Set 생성
            if (!eventListeners) {
                eventListeners =
                    new Set<InternalEventListener>();

                listeners.set(
                    eventType,
                    eventListeners
                );
            }

            // 내부 이벤트 리스너 생성
            const internalListener:
                InternalEventListener = (data) => {

                listener(
                    data as ErpEventDataMap[K]
                );
            };

            // 이벤트 리스너 등록
            eventListeners.add(internalListener);

            // 이벤트 리스너 해제 함수 반환
            return () => {
                const registeredListeners =
                    listeners.get(eventType);

                if (!registeredListeners) {
                    return;
                }

                registeredListeners.delete(
                    internalListener
                );

                // 등록된 리스너가 없는 경우 제거
                if (
                    registeredListeners.size === 0
                ) {
                    listeners.delete(eventType);
                }
            };
        },
        []
    );

    /**
     * 수신한 ERP 이벤트를 등록된 리스너에게 전달
     */
    const dispatchEvent = useCallback(
        (
            eventType: ErpEventType,
            data: unknown
        ): void => {

            const eventListeners =
                listenersRef.current.get(eventType);

            if (!eventListeners) {
                return;
            }

            // 이벤트 처리 중 리스너 변경에 대비하여 복사
            for (
                const listener of [...eventListeners]
                ) {
                try {
                    listener(data);

                } catch (error) {
                    console.error(
                        "[EventProvider] 이벤트 처리 오류:",
                        eventType,
                        error
                    );
                }
            }
        },
        []
    );

    /**
     * SSE 연결 생성 및 관리
     *
     * EventSource 기본 자동 재연결과
     * 완전히 종료된 연결의 직접 재연결을
     * 구분하여 처리합니다.
     *
     * 재연결 타이머 및 인증 상태 확인 요청은
     * 현재 Effect의 실행 범위에서 관리합니다.
     *
     * 컴포넌트가 종료되거나 Effect가 다시 실행되면
     * 이전 연결 및 관련 리소스를 모두 정리합니다.
     */
    useEffect(() => {

        /**
         * Effect 종료 여부
         *
         * 컴포넌트가 종료된 이후
         * 이전 비동기 작업이 상태를 변경하거나
         * 새로운 SSE 연결을 생성하지 않도록 합니다.
         */
        let disposed = false;

        /**
         * 인증 실패로 인한 재연결 중단 여부
         *
         * HTTP 401 응답을 받은 경우
         * 현재 Effect에서는 재연결을 중단합니다.
         *
         * 실제 로그인 화면 이동은
         * AuthProvider의 인증 처리 정책에 맡깁니다.
         */
        let authenticationFailed = false;

        /**
         * 직접 재연결 시도 횟수
         *
         * 연결 성공 시 0으로 초기화합니다.
         */
        let reconnectAttempts = 0;

        /**
         * 직접 재연결 타이머
         */
        let reconnectTimer:
            | ReturnType<typeof setTimeout>
            | null = null;

        /**
         * 인증 상태 확인 요청 취소 객체
         */
        let authCheckController:
            | AbortController
            | null = null;

        /**
         * 인증 상태 확인 제한 시간 타이머
         */
        let authCheckTimeoutTimer:
            | ReturnType<typeof setTimeout>
            | null = null;

        /**
         * 재연결 타이머 정리
         */
        function clearReconnectTimer(): void {
            if (reconnectTimer !== null) {
                clearTimeout(reconnectTimer);

                reconnectTimer = null;
            }
        }

        /**
         * 인증 상태 확인 제한 시간 타이머 정리
         */
        function clearAuthCheckTimeout(): void {
            if (authCheckTimeoutTimer !== null) {
                clearTimeout(authCheckTimeoutTimer);

                authCheckTimeoutTimer = null;
            }
        }

        /**
         * 현재 EventSource 연결 여부 확인
         *
         * Effect가 종료되었거나
         * 이전 EventSource에서 발생한 이벤트인 경우
         * 해당 이벤트를 처리하지 않습니다.
         */
        function isCurrentConnection(
            eventSource: EventSource
        ): boolean {
            return (
                !disposed &&
                eventSourceRef.current === eventSource
            );
        }

        /**
         * 권한 변경 이벤트 수신
         *
         * 기존 권한 변경 이벤트 검증 및
         * 리스너 전달 구조를 유지합니다.
         */
        function handlePermissionChanged(
            event: MessageEvent<string>
        ): void {
            /**
             * 종료된 Effect 또는 이전 연결에서
             * 발생한 이벤트 처리 방지
             */
            if (
                disposed ||
                event.currentTarget !==
                eventSourceRef.current
            ) {
                return;
            }

            try {
                const data: unknown =
                    JSON.parse(event.data);

                // 이벤트 데이터 유효성 검사
                if (
                    typeof data !== "object" ||
                    data === null ||
                    !("changedAt" in data) ||
                    typeof data.changedAt !== "string" ||
                    !Number.isFinite(
                        Date.parse(data.changedAt)
                    )
                ) {
                    console.warn(
                        "[EventProvider] 유효하지 않은 권한 변경 이벤트"
                    );

                    return;
                }

                // 등록된 이벤트 리스너에게 전달
                dispatchEvent(
                    ERP_EVENT_TYPES.PERMISSION_CHANGED,
                    data
                );

            } catch (error) {
                console.error(
                    "[EventProvider] 이벤트 파싱 오류:",
                    error
                );
            }
        }

        /**
         * 일정 변경 이벤트 수신
         *
         * 실제 일정 정보는 전달받지 않고
         * 등록된 리스너에게 변경 사실만 전달한다.
         */
        function handleScheduleChanged(
            event: MessageEvent<string>
        ): void {

            /**
             * 종료된 Effect 또는 이전 연결에서
             * 발생한 이벤트 처리 방지
             */
            if (
                disposed ||
                event.currentTarget !==
                eventSourceRef.current
            ) {
                return;
            }

            try {
                const data: unknown =
                    JSON.parse(event.data);

                // 이벤트 데이터 유효성 검사
                if (
                    typeof data !== "object" ||
                    data === null ||
                    !("changedAt" in data) ||
                    typeof data.changedAt !== "string" ||
                    !Number.isFinite(
                        Date.parse(data.changedAt)
                    )
                ) {
                    console.warn(
                        "[EventProvider] 유효하지 않은 일정 변경 이벤트"
                    );

                    return;
                }

                // 등록된 이벤트 리스너에게 전달
                dispatchEvent(
                    ERP_EVENT_TYPES.SCHEDULE_CHANGED,
                    data
                );

            } catch (error) {

                console.error(
                    "[EventProvider] 일정 변경 이벤트 파싱 오류:",
                    error
                );
            }
        }

        /**
         * 알림 변경 이벤트 수신
         * 사용자별 알림 내용은 인증된 API에서 조회한다.
         */
        function handleNotificationChanged(event: MessageEvent<string>): void {
            if (disposed || event.currentTarget !== eventSourceRef.current) {
                return;
            }

            try {
                const data: unknown = JSON.parse(event.data);
                if (
                    typeof data !== "object" || data === null ||
                    !("changedAt" in data) || typeof data.changedAt !== "string" ||
                    !Number.isFinite(Date.parse(data.changedAt)) ||
                    !("action" in data)
                ) {
                    return;
                }

                if (data.action === "CREATED") {
                    if (
                        !("notificationId" in data) ||
                        typeof data.notificationId !== "number" ||
                        !Number.isSafeInteger(data.notificationId) ||
                        data.notificationId <= 0
                    ) {
                        return;
                    }
                } else if (data.action !== "READ" && data.action !== "RESYNC") {
                    return;
                }

                dispatchEvent(ERP_EVENT_TYPES.NOTIFICATION_CHANGED, data);
            } catch (error) {
                console.error("[EventProvider] 알림 변경 이벤트 파싱 오류:", error);
            }
        }

        /**
         * 인증 무효화 이벤트 수신
         *
         * 비밀번호 변경, 비밀번호 초기화 및
         * 계정 비활성화 등으로 기존 인증이
         * 무효화된 경우 서버에서 전달합니다.
         *
         * 실제 인증 유효성 판단 및 로그인 화면 이동은
         * AuthProvider에서 처리합니다.
         */
        function handleAuthInvalidated(
            event: MessageEvent<string>
        ): void {
            /**
             * 종료된 Effect 또는 이전 연결에서
             * 발생한 이벤트 처리 방지
             */
            if (
                disposed ||
                event.currentTarget !==
                eventSourceRef.current
            ) {
                return;
            }

            try {
                const data: unknown =
                    JSON.parse(event.data);

                /**
                 * 인증 무효화 이벤트 데이터 검증
                 *
                 * 서버의 JWT 및 Redis 이벤트 검증과
                 * 동일한 인증 버전 범위를 적용합니다.
                 */
                if (
                    typeof data !== "object" ||
                    data === null ||
                    Array.isArray(data) ||
                    !("authVersion" in data) ||
                    typeof data.authVersion !== "number" ||
                    !Number.isSafeInteger(data.authVersion) ||
                    data.authVersion < 0 ||
                    data.authVersion > 2147483647 ||
                    !("changedAt" in data) ||
                    typeof data.changedAt !== "string" ||
                    !Number.isFinite(
                        Date.parse(data.changedAt)
                    )
                ) {
                    console.warn(
                        "[EventProvider] 유효하지 않은 인증 무효화 이벤트"
                    );

                    return;
                }

                /**
                 * 등록된 인증 무효화 이벤트 리스너에게 전달
                 *
                 * AuthProvider에서 현재 사용자 정보를
                 * 다시 조회하여 실제 인증 상태를 확인합니다.
                 *
                 * 이벤트 수신만으로 로그인 상태를
                 * 직접 변경하지 않습니다.
                 */
                dispatchEvent(
                    ERP_EVENT_TYPES.AUTH_INVALIDATED,
                    data
                );

            } catch (error) {
                console.error(
                    "[EventProvider] 인증 무효화 이벤트 파싱 오류:",
                    error
                );
            }
        }

        /**
         * 기존 EventSource 연결 종료
         *
         * 이벤트 리스너를 먼저 제거한 이후
         * EventSource 연결을 종료합니다.
         *
         * 종료된 연결에서 발생하는 이벤트가
         * 새로운 연결에 영향을 주지 않도록 합니다.
         */
        function closeEventSource(): void {
            const eventSource =
                eventSourceRef.current;

            if (!eventSource) {
                return;
            }

            /**
             * 현재 연결 참조 먼저 제거
             */
            eventSourceRef.current = null;

            /**
             * 권한 변경 이벤트 리스너 제거
             */
            eventSource.removeEventListener(
                ERP_EVENT_TYPES.PERMISSION_CHANGED,
                handlePermissionChanged
            );

            /**
             * 인증 무효화 이벤트 리스너 제거
             */
            eventSource.removeEventListener(
                ERP_EVENT_TYPES.AUTH_INVALIDATED,
                handleAuthInvalidated
            );

            /**
             * 일정 변경 이벤트 리스너 제거
             */
            eventSource.removeEventListener(
                ERP_EVENT_TYPES.SCHEDULE_CHANGED,
                handleScheduleChanged
            );

            // 알림 이벤트 리스너 제거
            eventSource.removeEventListener(
                ERP_EVENT_TYPES.NOTIFICATION_CHANGED,
                handleNotificationChanged,
            );

            /**
             * 연결 상태 이벤트 리스너 제거
             */
            eventSource.onopen = null;
            eventSource.onerror = null;

            /**
             * SSE 연결 종료
             */
            eventSource.close();
        }

        /**
         * 재연결 전 사용자 인증 상태 확인
         *
         * EventSource의 오류 이벤트에서는
         * HTTP 응답 상태 코드를 직접 확인할 수 없습니다.
         *
         * 따라서 기존 현재 사용자 조회 API를 호출하여
         * 인증 만료와 일시적인 서버 장애를 구분합니다.
         *
         * 현재 사용자 조회 API에서 JWT 인증 버전과
         * DB의 인증 버전도 함께 검증합니다.
         */
        async function checkAuthentication(): Promise<
            "AUTHENTICATED" |
            "UNAUTHORIZED" |
            "RETRY"
        > {
            const controller = new AbortController();

            authCheckController = controller;

            /**
             * 인증 상태 확인 요청 제한 시간
             *
             * 서버가 응답하지 않는 경우
             * 인증 상태 확인 요청이 무기한
             * 대기하지 않도록 처리합니다.
             */
            authCheckTimeoutTimer = setTimeout(() => {
                controller.abort();

            }, AUTH_CHECK_TIMEOUT);

            try {
                const response = await fetch(
                    "/api/auth/current-user",
                    {
                        method: "GET",
                        credentials: "same-origin",
                        cache: "no-store",
                        signal: controller.signal,
                    }
                );

                /**
                 * 로그인 인증 만료 또는
                 * 유효하지 않은 사용자 계정
                 *
                 * JWT와 DB의 인증 버전이
                 * 일치하지 않는 경우도 포함합니다.
                 */
                if (response.status === 401) {
                    return "UNAUTHORIZED";
                }

                /**
                 * 일시적인 서버 응답 오류
                 */
                if (!response.ok) {
                    return "RETRY";
                }

                /**
                 * 현재 사용자 조회 성공 여부 확인
                 */
                const result = await response.json();

                if (
                    result?.success === true &&
                    result.data
                ) {
                    return "AUTHENTICATED";
                }

                return "RETRY";

            } catch (error) {
                if (!disposed) {
                    console.warn(
                        "[EventProvider] 재연결 인증 확인 실패:",
                        error
                    );
                }

                return "RETRY";

            } finally {
                /**
                 * 인증 확인 요청 리소스 정리
                 */
                clearAuthCheckTimeout();

                if (
                    authCheckController === controller
                ) {
                    authCheckController = null;
                }
            }
        }

        /**
         * EventSource 직접 재연결 예약
         *
         * 기존 EventSource가 완전히 종료된 경우에만
         * 호출합니다.
         *
         * 지수 백오프를 적용하여
         * 반복적인 재연결 요청으로 인한
         * 서버 부담을 줄입니다.
         *
         * - 최초 재연결: 1초
         * - 이후 재연결: 2초, 4초, 8초, 16초
         * - 최대 재연결 대기 시간: 30초
         */
        function scheduleReconnect(): void {
            /**
             * 종료된 Effect 또는 인증 실패 상태에서는
             * 재연결을 예약하지 않습니다.
             */
            if (
                disposed ||
                authenticationFailed
            ) {
                return;
            }

            /**
             * 재연결 타이머 또는 인증 확인 요청이
             * 이미 존재하는 경우 중복 실행 방지
             */
            if (
                reconnectTimer !== null ||
                authCheckController !== null
            ) {
                return;
            }

            /**
             * 현재 연결이 존재하는 경우
             * EventSource 기본 자동 재연결에 맡깁니다.
             */
            if (eventSourceRef.current !== null) {
                return;
            }

            /**
             * 직접 재연결 대기 시간 계산
             */
            const delay = Math.min(
                SSE_RECONNECT_BASE_DELAY *
                Math.pow(
                    2,
                    Math.min(reconnectAttempts, 5)
                ),
                SSE_RECONNECT_MAX_DELAY
            );

            reconnectAttempts++;

            setConnectionStatus("RECONNECTING");

            /**
             * 직접 재연결 예약
             */
            reconnectTimer = setTimeout(() => {
                reconnectTimer = null;

                void reconnect();

            }, delay);
        }

        /**
         * 완전히 종료된 SSE 연결 복구
         *
         * 현재 사용자 인증 상태를 확인한 이후
         * 새로운 EventSource를 생성합니다.
         */
        async function reconnect(): Promise<void> {
            if (
                disposed ||
                authenticationFailed ||
                authCheckController !== null ||
                eventSourceRef.current !== null
            ) {
                return;
            }

            /**
             * 재연결 전 사용자 인증 상태 확인
             */
            const authenticationStatus =
                await checkAuthentication();

            /**
             * 비동기 요청 완료 이후
             * Effect 종료 여부 재확인
             */
            if (disposed) {
                return;
            }

            /**
             * 사용자 인증 만료
             *
             * 불필요한 SSE 재연결 요청을 중단합니다.
             *
             * 인증 실패 상태 변경을 통해
             * AuthProvider에 인증 상태 재확인을 요청합니다.
             *
             * 실제 로그인 화면 이동은
             * AuthProvider에서 처리합니다.
             */
            if (
                authenticationStatus === "UNAUTHORIZED"
            ) {
                authenticationFailed = true;

                setConnectionStatus("DISCONNECTED");

                /**
                 * 인증 실패 발생 상태 갱신
                 *
                 * AuthProvider에서 값의 변경을 감지하여
                 * 현재 사용자 인증 상태를 다시 확인합니다.
                 *
                 * HTTP 401 응답에는 인증 버전 정보가
                 * 포함되어 있지 않으므로 별도의
                 * 클라이언트 상태를 사용합니다.
                 */
                setAuthenticationFailureVersion(
                    (previousVersion) =>
                        previousVersion + 1
                );

                console.info(
                    "[EventProvider] 인증 만료로 SSE 재연결 중단"
                );

                return;
            }

            /**
             * 일시적인 네트워크 또는 서버 장애
             *
             * 인증 만료로 확정하지 않고
             * 일정 시간 이후 다시 확인합니다.
             */
            if (authenticationStatus === "RETRY") {
                scheduleReconnect();

                return;
            }

            /**
             * 인증 정상 상태에서 SSE 연결 재생성
             */
            connect();
        }

        /**
         * SSE 연결 생성
         *
         * 최초 연결 또는 완전히 종료된
         * EventSource의 복구에 사용합니다.
         */
        function connect(): void {
            if (
                disposed ||
                authenticationFailed ||
                eventSourceRef.current !== null
            ) {
                return;
            }

            /**
             * 기존 재연결 타이머 정리
             */
            clearReconnectTimer();

            /**
             * 최초 연결과 직접 재연결 상태 구분
             */
            setConnectionStatus(
                reconnectAttempts === 0
                    ? "CONNECTING"
                    : "RECONNECTING"
            );

            try {
                /**
                 * SSE 연결 생성
                 */
                const eventSource =
                    new EventSource("/api/events");

                eventSourceRef.current = eventSource;

                /**
                 * SSE 연결 성공
                 *
                 * 최초 연결 및 EventSource 기본
                 * 자동 재연결 성공 시에도 호출됩니다.
                 */
                eventSource.onopen = () => {
                    if (
                        !isCurrentConnection(eventSource)
                    ) {
                        return;
                    }

                    /**
                     * 직접 재연결 시도 횟수 초기화
                     */
                    reconnectAttempts = 0;

                    clearReconnectTimer();

                    /**
                     * SSE 연결 상태 갱신
                     */
                    setConnectionStatus("CONNECTED");

                    /**
                     * SSE 연결 성공 횟수 증가
                     *
                     * 함수형 상태 업데이트를 사용하여
                     * 이전 상태를 기준으로 증가시킵니다.
                     */
                    setConnectionVersion(
                        (previousVersion) =>
                            previousVersion + 1
                    );
                };

                /**
                 * SSE 연결 오류
                 *
                 * 일반적인 연결 장애는 EventSource의
                 * 기본 자동 재연결 기능을 사용합니다.
                 *
                 * EventSource가 완전히 종료된 경우에만
                 * 별도의 재연결 작업을 예약합니다.
                 */
                eventSource.onerror = () => {
                    if (
                        !isCurrentConnection(eventSource)
                    ) {
                        return;
                    }

                    /**
                     * EventSource 완전 종료
                     */
                    if (
                        eventSource.readyState ===
                        EventSource.CLOSED
                    ) {
                        closeEventSource();

                        scheduleReconnect();

                        return;
                    }

                    /**
                     * EventSource 기본 자동 재연결
                     *
                     * 새로운 EventSource를 생성하지 않고
                     * 기존 연결의 복구를 기다립니다.
                     */
                    setConnectionStatus("RECONNECTING");
                };

                /**
                 * 권한 변경 이벤트 리스너 등록
                 */
                eventSource.addEventListener(
                    ERP_EVENT_TYPES.PERMISSION_CHANGED,
                    handlePermissionChanged
                );

                /**
                 * 인증 무효화 이벤트 리스너 등록
                 *
                 * 기존 권한 변경 이벤트와 구분하여
                 * 인증 무효화 이벤트를 처리합니다.
                 */
                eventSource.addEventListener(
                    ERP_EVENT_TYPES.AUTH_INVALIDATED,
                    handleAuthInvalidated
                );

                /**
                 * 일정 변경 이벤트 리스너 등록
                 */
                eventSource.addEventListener(
                    ERP_EVENT_TYPES.SCHEDULE_CHANGED,
                    handleScheduleChanged
                );

                // 기존 SSE 연결에 공통 알림 이벤트 등록
                eventSource.addEventListener(
                    ERP_EVENT_TYPES.NOTIFICATION_CHANGED,
                    handleNotificationChanged,
                );

            } catch (error) {
                /**
                 * EventSource 생성 또는 초기화 오류
                 */
                closeEventSource();

                console.error(
                    "[EventProvider] SSE 연결 생성 실패:",
                    error
                );

                scheduleReconnect();
            }
        }

        /**
         * 인증 정상화 이후 SSE 연결 복구
         *
         * 인증 실패로 인해 재연결이 중단된 상태에서만
         * 기존 재연결 정책을 다시 활성화합니다.
         *
         * 정상적으로 연결되어 있거나 일반적인 네트워크
         * 장애로 재연결 중인 경우에는 별도로 처리하지 않습니다.
         */
        function resumeAfterAuthentication(): void {

            /**
             * 종료된 Effect 또는 인증 실패로 인해
             * 중단된 상태가 아닌 경우 복구하지 않습니다.
             */
            if (
                disposed ||
                !authenticationFailed
            ) {
                return;
            }

            /**
             * 인증 실패로 인한 재연결 중단 상태 해제
             */
            authenticationFailed = false;

            /**
             * 기존 재연결 시도 횟수 초기화
             *
             * 인증이 정상화된 경우 최초 재연결
             * 대기 시간부터 다시 적용합니다.
             */
            reconnectAttempts = 0;

            /**
             * 기존 재연결 정책 재사용
             *
             * EventSource를 즉시 생성하지 않고
             * 기존 재연결 예약 및 인증 확인 절차를
             * 거쳐 새로운 연결을 생성합니다.
             */
            scheduleReconnect();
        }

        /**
         * 현재 Effect의 SSE 연결 복구 함수 등록
         *
         * AuthProvider에서 인증 정상화 이후
         * 현재 Effect의 연결 복구를 요청할 수 있습니다.
         */
        resumeConnectionRef.current =
            resumeAfterAuthentication;

        /**
         * 최초 SSE 연결 생성
         */
        connect();

        /**
         * SSE 연결 종료 및 자원 정리
         *
         * - Effect 종료 상태 설정
         * - 재연결 타이머 제거
         * - 인증 확인 제한 시간 타이머 제거
         * - 진행 중인 인증 확인 요청 취소
         * - 권한 변경 이벤트 리스너 제거
         * - 인증 무효화 이벤트 리스너 제거
         * - EventSource 상태 이벤트 리스너 제거
         * - SSE 연결 종료
         *
         * React Strict Mode 또는 Hot Reload로
         * Effect가 다시 실행되더라도
         * 이전 연결 및 비동기 작업이
         * 새로운 연결에 영향을 주지 않도록 합니다.
         */
        return () => {
            /**
             * Effect 종료 상태 먼저 설정
             */
            disposed = true;

            /**
             * 현재 Effect의 SSE 연결 복구 함수 참조 제거
             *
             * 이전 Effect의 종료 처리가 새로운 Effect에서
             * 등록한 복구 함수에 영향을 주지 않도록 합니다.
             */
            if (
                resumeConnectionRef.current ===
                resumeAfterAuthentication
            ) {
                resumeConnectionRef.current = null;
            }

            /**
             * 재연결 타이머 정리
             */
            clearReconnectTimer();

            /**
             * 인증 상태 확인 제한 시간 타이머 정리
             */
            clearAuthCheckTimeout();

            /**
             * 진행 중인 인증 상태 확인 요청 취소
             */
            if (authCheckController !== null) {
                authCheckController.abort();

                authCheckController = null;
            }

            /**
             * 현재 SSE 연결 종료
             */
            closeEventSource();
        };

    }, [dispatchEvent]);

    /**
     * Context 제공 객체
     *
     * SSE 연결 상태, 연결 성공 횟수 및
     * 재연결 인증 실패 발생 횟수가 변경되면
     * Context 사용 컴포넌트에 반영합니다.
     *
     * 인증 정상화 이후 SSE 연결 복구 요청 함수도
     * 함께 제공합니다.
     */
    const contextValue =
        useMemo<EventContextValue>(
            () => ({
                connectionStatus,
                connectionVersion,
                authenticationFailureVersion,
                resumeConnection,
                subscribe,
            }),
            [
                connectionStatus,
                connectionVersion,
                authenticationFailureVersion,
                resumeConnection,
                subscribe,
            ]
        );

    return (
        <EventContext.Provider value={contextValue}>
            {children}
        </EventContext.Provider>
    );
}

/**
 * ERP 이벤트 공통 Hook
 */
export function useEvent(): EventContextValue {

    const context = useContext(EventContext);

    if (!context) {
        throw new Error(
            "useEvent는 EventProvider 내부에서 사용해야 합니다."
        );
    }

    return context;
}
