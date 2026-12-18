"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { NOTIFICATION_SETTINGS } from "../policy";
import type { NotificationItem } from "../types";

interface Props {
    item: NotificationItem;
    onDismiss: (id: number) => void;
    onSelect: (item: NotificationItem) => void;
}

/**
 * 우측 하단 알림 팝업.
 * hover 또는 키보드 포커스 시 타이머를 멈추며 닫기는 읽음 처리와 분리한다.
 */
export default function NotificationToast({ item, onDismiss, onSelect }: Props) {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const remainingRef = useRef<number>(NOTIFICATION_SETTINGS.TOAST_DURATION_MS);
    const paused = hovered || focused;

    useEffect(() => {
        if (paused) return;
        const start = performance.now();
        const timeout = setTimeout(() => onDismiss(item.notification_id), remainingRef.current);
        return () => {
            clearTimeout(timeout);
            remainingRef.current = Math.max(0, remainingRef.current - (performance.now() - start));
        };
    }, [paused, onDismiss, item.notification_id]);

    return (
        <article
            className="erp-notification-toast"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)}
            onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
            }}
        >
            <span className="erp-notification-symbol"><Bell size={20} aria-hidden="true" /></span>
            <button type="button" className="erp-notification-toast-body" onClick={() => onSelect(item)}>
                <strong>{item.notification_title}</strong>
                <span>{item.notification_message}</span>
            </button>
            <button type="button" className="erp-notification-icon-button" aria-label="알림 팝업 닫기" onClick={() => onDismiss(item.notification_id)}>
                <X size={17} aria-hidden="true" />
            </button>
        </article>
    );
}
