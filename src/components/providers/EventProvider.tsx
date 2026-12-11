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
} from "@/lib/event-types";

/**
 * SSE 연결 상태
 */
export type EventConnectionStatus =
    | "DISCONNECTED"
    | "CONNECTING"
    | "CONNECTED"
    | "RECONNECTING";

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
 */
interface EventContextValue {
    connectionStatus: EventConnectionStatus;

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
 * - ERP 이벤트 수신
 * - 이벤트별 리스너 등록 및 해제
 * - 등록된 리스너에게 이벤트 전달
 */
export function EventProvider({
                                  children,
                              }: EventProviderProps) {

    // SSE 연결 상태
    const [
        connectionStatus,
        setConnectionStatus,
    ] = useState<EventConnectionStatus>(
        "DISCONNECTED"
    );

    // SSE 연결 객체
    const eventSourceRef =
        useRef<EventSource | null>(null);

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
        <K extends ErpEventType,>(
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
     */
    useEffect(() => {

        setConnectionStatus("CONNECTING");

        // SSE 연결 생성
        const eventSource =
            new EventSource("/api/events");

        eventSourceRef.current = eventSource;

        /**
         * SSE 연결 성공
         */
        eventSource.onopen = () => {
            setConnectionStatus("CONNECTED");
        };

        /**
         * SSE 연결 오류
         *
         * EventSource의 기본 자동 재연결 기능을 사용한다.
         */
        eventSource.onerror = () => {

            if (
                eventSource.readyState ===
                EventSource.CLOSED
            ) {
                setConnectionStatus(
                    "DISCONNECTED"
                );

                return;
            }

            setConnectionStatus(
                "RECONNECTING"
            );
        };

        /**
         * 권한 변경 이벤트 수신
         */
        const handlePermissionChanged = (
            event: MessageEvent<string>
        ) => {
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
        };

        // 권한 변경 이벤트 리스너 등록
        eventSource.addEventListener(
            ERP_EVENT_TYPES.PERMISSION_CHANGED,
            handlePermissionChanged
        );

        /**
         * SSE 연결 종료 및 자원 정리
         */
        return () => {

            eventSource.removeEventListener(
                ERP_EVENT_TYPES.PERMISSION_CHANGED,
                handlePermissionChanged
            );

            eventSource.onopen = null;
            eventSource.onerror = null;

            // SSE 연결 종료
            eventSource.close();

            if (
                eventSourceRef.current === eventSource
            ) {
                eventSourceRef.current = null;
            }
        };

    }, [dispatchEvent]);

    /**
     * Context 제공 객체
     */
    const contextValue =
        useMemo<EventContextValue>(
            () => ({
                connectionStatus,
                subscribe,
            }),
            [
                connectionStatus,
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