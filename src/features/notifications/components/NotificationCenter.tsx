"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Check, RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import type { CurrentUser } from "@/components/providers/AuthProvider";
import { useWorkspace } from "@/features/workspace/context";
import { hasWorkspacePage } from "@/features/workspace/registry";
import { useNotifications } from "../hooks/useNotifications";
import { isNotificationTargetPath } from "../policy";
import type { NotificationItem } from "../types";
import NotificationToast from "./NotificationToast";

/** 알림 조회 시각은 기존 일정 기능과 동일한 한국 시간 기준으로 표시한다. */
const DATE_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
});

/** 현재 사용자에게 접근 가능한 메뉴인지 확인한다. 서버 Proxy 및 API 검증은 별도로 유지된다. */
function canOpenNotificationPath(menus: CurrentUser["sidebarMenus"], allowedCodes: readonly string[], pathname: string): boolean {
    return menus.some(menu =>
        (menu.menuPath === pathname && allowedCodes.includes(menu.menuCode)) ||
        canOpenNotificationPath(menu.children, allowedCodes, pathname)
    );
}

/**
 * 헤더 알림센터와 하단 실시간 팝업.
 * Header가 현재 사용자 ID를 key로 전달하므로 계정 변경 시 이전 상태가 초기화된다.
 * React 상태 훅으로 알림 기능을 분리하며 기존 Auth/EventProvider를 수정하지 않는다
 * (EventProvider에는 새로운 이벤트 종류만 등록한다).
 */
export default function NotificationCenter({ user }: { user: CurrentUser }) {
    const [open, setOpen] = useState(false);
    const [navigationError, setNavigationError] = useState("");
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const { openTab } = useWorkspace();
    const router = useRouter();
    const {
        list, toasts, error, loading, saving, loadMore, markRead, dismissToast, refresh,
    } = useNotifications(user.userId);

    /** 바깥 클릭과 ESC로 알림 패널을 닫는다. */
    useEffect(() => {
        if (!open) return;
        const outside = (event: PointerEvent) => {
            if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setOpen(false);
                triggerRef.current?.focus();
            }
        };
        document.addEventListener("pointerdown", outside);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("keydown", escape);
        };
    }, [open]);

    /** 선택한 알림을 읽음 처리하고 접근 가능한 업무 경로만 연다. */
    const selectNotification = useCallback(async (item: NotificationItem) => {
        setNavigationError("");
        if (item.read_dt === null && !await markRead({ action: "ONE", notificationId: item.notification_id })) {
            setOpen(true);
            return;
        }

        dismissToast(item.notification_id);
        const path = item.target_path;
        if (!path) {
            // 경로가 없는 알림은 목록에서 본문 확인이 가능하도록 유지한다.
            setOpen(true);
            return;
        }

        if (!isNotificationTargetPath(path) ||
            !canOpenNotificationPath(user.sidebarMenus, user.menus, path)) {
            setNavigationError("현재 접근할 수 없는 업무 화면입니다.");
            setOpen(true);
            return;
        }

        setOpen(false);
        if (hasWorkspacePage(path)) {
            openTab({ pathname: path });
        } else {
            router.push(path);
        }
    }, [dismissToast, markRead, openTab, router, user.menus, user.sidebarMenus]);

    return (
        <div ref={rootRef} className="erp-notification-center">
            {/* 헤더 알림 아이콘: 미읽음 개수는 DB 기준 전체 개수를 사용한다. */}
            <button
                ref={triggerRef}
                type="button"
                className="erp-notification-trigger"
                aria-label={`알림, 미읽음 ${list.unreadCount}건`}
                aria-expanded={open}
                aria-controls="erp-notification-panel"
                onClick={() => {
                    if (!open) {
                        setNavigationError("");
                        refresh("RECOVERY");
                    }
                    setOpen(value => !value);
                }}
            >
                <Bell size={22} aria-hidden="true" />
                {list.unreadCount > 0 && (
                    <span className="erp-notification-count" aria-hidden="true">
                        {list.unreadCount > 99 ? "99+" : list.unreadCount}
                    </span>
                )}
            </button>

            {/* 페이지네이션: 같은 알림 패널에서 이전 알림을 추가 확인한다. */}
            {open && (
                <section id="erp-notification-panel" className="erp-notification-panel" aria-label="알림 목록">
                    <div className="erp-notification-panel-header">
                        <div className="erp-notification-heading">
                            <h2>알림</h2>
                            <span>{list.unreadCount}건 미읽음</span>
                        </div>
                        <div className="erp-notification-actions">
                            <button type="button" className="erp-notification-text-button" disabled={saving || list.unreadCount === 0} onClick={() => void markRead({ action: "ALL" })}>모두 읽음</button>
                            <button type="button" className="erp-notification-icon-button" aria-label="알림 새로고침" onClick={() => refresh("RECOVERY")}>
                                <RefreshCw size={17} aria-hidden="true" />
                            </button>
                            <button type="button" className="erp-notification-icon-button" aria-label="알림 목록 닫기" onClick={() => { setOpen(false); triggerRef.current?.focus(); }}>
                                <X size={18} aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                    {(error || navigationError) && (
                        <div className="erp-notification-error" role="alert">{error || navigationError}</div>
                    )}

                    <div className="erp-notification-list" aria-busy={loading}>
                        {list.items.length === 0 && (
                            <p className="erp-notification-empty">{loading ? "알림을 조회하고 있습니다." : error ? "알림을 불러오지 못했습니다." : "받은 알림이 없습니다."}</p>
                        )}
                        {list.items.map(item => (
                            <article key={item.notification_id} className={`erp-notification-row${item.read_dt === null ? " is-unread" : ""}`}>
                                <span className="erp-notification-symbol"><Bell size={18} aria-hidden="true" /></span>
                                <button type="button" className="erp-notification-row-body" onClick={() => void selectNotification(item)}>
                                    <strong>{item.notification_title}</strong>
                                    <span>{item.notification_message}</span>
                                    <time dateTime={item.create_dt}>{DATE_FORMATTER.format(new Date(item.create_dt))}</time>
                                </button>
                                {item.read_dt === null && (
                                    <button type="button" className="erp-notification-icon-button" title="읽음 처리" aria-label={`${item.notification_title} 읽음 처리`} disabled={saving} onClick={() => void markRead({ action: "ONE", notificationId: item.notification_id })}>
                                        <Check size={17} aria-hidden="true" />
                                    </button>
                                )}
                            </article>
                        ))}
                    </div>
                    {list.nextCursor !== null && (
                        <button type="button" className="erp-notification-more" disabled={loading || saving} onClick={() => void loadMore()}>
                            {loading ? "조회 중..." : "이전 알림 더 보기"}
                        </button>
                    )}
                </section>
            )}

            {/* 동일한 SSE 연결에서 받은 알림을 하단 팝업으로 표현한다. */}
            <div className="erp-notification-toasts" aria-live="polite" aria-atomic="false">
                {toasts.map(item => (
                    <NotificationToast key={item.notification_id} item={item} onDismiss={dismissToast} onSelect={selectNotification} />
                ))}
            </div>
        </div>
    );
}
