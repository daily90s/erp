"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useEvent } from "@/components/providers/EventProvider";
import { ERP_EVENT_TYPES } from "@/lib/events/types";
import { ApiError } from "@/lib/api-error";
import { getNotificationsApi, readNotificationsApi } from "../api";
import { NOTIFICATION_SETTINGS as SETTINGS, clearNotificationSession, notificationSessionKey } from "../policy";
import type { NotificationItem, NotificationList, NotificationReadInput } from "../types";

type RefreshReason = "READ" | "RECOVERY" | "LIVE";

const EMPTY_LIST: NotificationList = {
    items: [], unreadCount: 0, latestUnread: [], nextCursor: null,
};

/**
 * 로그인 사용자별 공통 알림 상태.
 *
 * Header에 한 번 마운트되므로 업무 탭 이동과 무관하게 유지된다.
 * SSE는 재조회 신호로 사용하고, DB 데이터는 API로 확인한다.
 * Redis 장애 또는 이벤트 누락에 대비해 화면 활성 상태에서 60초마다 재조회한다.
 */
export function useNotifications(userId: number) {
    const { subscribe, connectionVersion } = useEvent();
    const [list, setList] = useState<NotificationList>(EMPTY_LIST);
    const [toasts, setToasts] = useState<NotificationItem[]>([]);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    // 요청 순서, 생명주기, 중복 팝업 및 이벤트 병합 관리
    const mountedRef = useRef(false);
    const requestRef = useRef<AbortController | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const reasonRef = useRef<RefreshReason>("READ");
    const pendingIdsRef = useRef(new Set<number>());
    const initializedRef = useRef(false);
    const watermarkRef = useRef(0);
    const shownRef = useRef(new Set<number>());
    const savingRef = useRef(false);

    const dismissToast = useCallback((id: number) => {
        setToasts(previous => previous.filter(item => item.notification_id !== id));
    }, []);

    /**
     * 신규 또는 누락 이벤트에 해당하는 팝업 선별.
     * 최초 로그인 시 1건, 실시간 수신 시 최대 3건, 재연결 시 1건.
     * 새로고침 중복 표시는 sessionStorage에 기록한 기준값으로 방지한다.
     */
    const applyToasts = useCallback((data: NotificationList, reason: RefreshReason) => {
        const latestId = data.items[0]?.notification_id ?? 0;
        const previousWatermark = watermarkRef.current;
        let candidates: NotificationItem[] = [];

        if (!initializedRef.current) {
            let hasSession = false;
            try {
                hasSession = sessionStorage.getItem(notificationSessionKey(userId)) !== null;
            } catch {
                // 저장소 사용 제한 시 현재 마운트 내 중복 방지만 적용한다.
            }
            initializedRef.current = true;
            if (!hasSession) {
                candidates = data.latestUnread.slice(0, 1);
            } else if (reason === "LIVE") {
                candidates = data.latestUnread.filter(item => pendingIdsRef.current.has(item.notification_id));
            }
            try {
                sessionStorage.setItem(notificationSessionKey(userId), "1");
            } catch {
                // 알림 조회 성공과 브라우저 저장소 오류를 분리한다.
            }
        } else if (reason !== "READ") {
            const newUnread = data.latestUnread.filter(item =>
                item.notification_id > previousWatermark ||
                pendingIdsRef.current.has(item.notification_id)
            );
            candidates = newUnread.slice(0, reason === "LIVE" ? SETTINGS.MAX_TOASTS : 1);
        }

        // 이미 표시한 알림과 중복된 SSE 이벤트를 제거한다.
        const fresh = candidates.filter(item => !shownRef.current.has(item.notification_id));
        for (const item of fresh) {
            shownRef.current.add(item.notification_id);
        }
        // 현재 받은 DB 목록의 읽음 처리 여부를 팝업에도 반영한다.
        const readIds = new Set(data.items.filter(item => item.read_dt !== null).map(item => item.notification_id));
        setToasts(previous => [
            ...fresh,
            ...previous.filter(item => !readIds.has(item.notification_id) && !fresh.some(next => next.notification_id === item.notification_id)),
        ].sort((a, b) => b.notification_id - a.notification_id).slice(0, SETTINGS.MAX_TOASTS));

        // READ 이벤트가 다른 생성 이벤트의 신규 알림 기준값을 미리 소비하지 않도록 한다.
        if (reason !== "READ" || previousWatermark === 0) {
            watermarkRef.current = Math.max(previousWatermark, latestId);
        }
        if (reason !== "READ") {
            // 응답에 반영된 이벤트만 제거한다. 조회 중 새로 수신한 이벤트는 다음 갱신에 남긴다.
            const returned = new Set([...data.items, ...data.latestUnread].map(item => item.notification_id));
            for (const id of pendingIdsRef.current) {
                if (returned.has(id) || id <= latestId) pendingIdsRef.current.delete(id);
            }
        }
    }, [userId]);

    /**
     * 첫 페이지 갱신.
     * 이전 요청을 취소하고 최신 요청의 응답만 반영하여 순서 역전 오류를 방지한다.
     */
    const refresh = useCallback(async (reason: RefreshReason = "RECOVERY") => {
        if (!mountedRef.current) return;
        requestRef.current?.abort();
        const controller = new AbortController();
        requestRef.current = controller;
        try {
            const data = await getNotificationsApi(null, controller.signal);
            if (!mountedRef.current || controller.signal.aborted) return;
            setList(data);
            setError("");
            applyToasts(data, reason);
        } catch (failure) {
            if (mountedRef.current && !controller.signal.aborted) {
                if (failure instanceof ApiError && failure.status === 401) clearNotificationSession(userId);
                setError(failure instanceof Error ? failure.message : "알림 조회에 실패했습니다.");
            }
        } finally {
            if (requestRef.current === controller) requestRef.current = null;
            if (mountedRef.current && !controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, [applyToasts, userId]);

    /**
     * 연속된 이벤트는 짧게 병합한다.
     * 생성 이벤트는 읽음/복구 신호보다 우선해 팝업 표시 조건을 유지한다.
     */
    const queueRefresh = useCallback((reason: RefreshReason) => {
        if (!mountedRef.current) return;
        if (reason === "LIVE" || (reason === "RECOVERY" && reasonRef.current !== "LIVE")) {
            reasonRef.current = reason;
        }
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            const nextReason = pendingIdsRef.current.size > 0 ? "LIVE" : reasonRef.current;
            reasonRef.current = "READ";
            void refresh(nextReason);
        }, SETTINGS.EVENT_DEBOUNCE_MS);
    }, [refresh]);

    useEffect(() => {
        mountedRef.current = true;
        const unsubscribe = subscribe(ERP_EVENT_TYPES.NOTIFICATION_CHANGED, data => {
            if (data.action === "CREATED") {
                pendingIdsRef.current.add(data.notificationId);
            }
            queueRefresh(data.action === "CREATED" ? "LIVE" :
                data.action === "RESYNC" ? "RECOVERY" : "READ");
        });
        const unsubscribeAuth = subscribe(ERP_EVENT_TYPES.AUTH_INVALIDATED, () => {
            clearNotificationSession(userId);
        });

        // Redis와 SSE가 동시에 장애 상태여도 DB 조회는 유지한다.
        const resume = () => {
            if (document.visibilityState === "visible") queueRefresh("RECOVERY");
        };
        const interval = setInterval(resume, SETTINGS.FALLBACK_REFRESH_MS);
        document.addEventListener("visibilitychange", resume);
        window.addEventListener("focus", resume);
        queueRefresh("RECOVERY");

        return () => {
            mountedRef.current = false;
            requestRef.current?.abort();
            if (timerRef.current !== null) clearTimeout(timerRef.current);
            timerRef.current = null;
            unsubscribe();
            unsubscribeAuth();
            clearInterval(interval);
            document.removeEventListener("visibilitychange", resume);
            window.removeEventListener("focus", resume);
        };
    }, [subscribe, queueRefresh, userId]);

    /** SSE 재연결 직후 서버에 저장된 최신 알림 동기화 */
    useEffect(() => {
        if (connectionVersion > 0) queueRefresh("RECOVERY");
    }, [connectionVersion, queueRefresh]);

    /** 이전 알림 추가 조회. 최신 갱신과 동시에 실행되면 최신 갱신이 우선한다. */
    const loadMore = useCallback(async () => {
        if (list.nextCursor === null || loading || saving || !mountedRef.current || requestRef.current) return;
        const controller = new AbortController();
        requestRef.current = controller;
        setLoading(true);
        try {
            const data = await getNotificationsApi(list.nextCursor, controller.signal);
            if (!mountedRef.current || controller.signal.aborted) return;
            setList(previous => {
                const seen = new Set(previous.items.map(item => item.notification_id));
                return {
                    ...data,
                    items: [...previous.items, ...data.items.filter(item => !seen.has(item.notification_id))],
                };
            });
            setError("");
        } catch (failure) {
            if (mountedRef.current && !controller.signal.aborted) {
                if (failure instanceof ApiError && failure.status === 401) clearNotificationSession(userId);
                setError(failure instanceof Error ? failure.message : "알림 조회에 실패했습니다.");
            }
        } finally {
            if (requestRef.current === controller) requestRef.current = null;
            if (mountedRef.current && !controller.signal.aborted) setLoading(false);
        }
    }, [list.nextCursor, loading, saving, userId]);

    /** 읽음 처리가 성공한 경우에만 팝업을 닫고 서버 데이터를 다시 조회한다. */
    const markRead = useCallback(async (input: NotificationReadInput): Promise<boolean> => {
        if (savingRef.current || !mountedRef.current) return false;
        savingRef.current = true;
        setSaving(true);
        try {
            await readNotificationsApi(input);
            if (!mountedRef.current) return false;
            setToasts(previous => input.action === "ALL" ? [] :
                previous.filter(item => item.notification_id !== input.notificationId));
            queueRefresh("READ");
            return true;
        } catch (failure) {
            if (mountedRef.current) {
                if (failure instanceof ApiError && failure.status === 401) clearNotificationSession(userId);
                setError(failure instanceof Error ? failure.message : "읽음 처리에 실패했습니다.");
            }
            return false;
        } finally {
            savingRef.current = false;
            if (mountedRef.current) setSaving(false);
        }
    }, [queueRefresh, userId]);

    return { list, toasts, error, loading, saving, loadMore, markRead, dismissToast, refresh: queueRefresh };
}
