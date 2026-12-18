"use client";

import {
    useId,
    useLayoutEffect,
    useRef,
    type KeyboardEvent,
    type ReactNode,
    type RefObject,
} from "react";
import Button from "./Button";

export type ModalSize = "sm" | "md" | "lg" | "xl";
export type ModalScope = "viewport" | "workspace";

export interface ModalProps {
    open: boolean;
    title: ReactNode;
    children?: ReactNode;
    description?: ReactNode;
    footer?: ReactNode;
    onClose: () => void;
    size?: ModalSize;
    scope?: ModalScope;
    active?: boolean;
    busy?: boolean;
    showClose?: boolean;
    closeOnEscape?: boolean;
    role?: "dialog" | "alertdialog";
    initialFocusRef?: RefObject<HTMLElement | null>;
    className?: string;
    overlayClassName?: string;
}

const FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type=hidden])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]",
    "[contenteditable=true]",
].join(",");

/** 실제 화면에 표시된 키보드 이동 대상만 찾는다. */
function getFocusableElements(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((element) =>
            element.tabIndex >= 0 &&
            element.getClientRects().length > 0 &&
            !element.closest("[inert], [aria-hidden=true]") &&
            window.getComputedStyle(element).visibility !== "hidden"
        );
}

/**
 * 공통 모달 외곽 구조.
 *
 * viewport: 기존 전체 화면 모달처럼 fixed 배경을 사용한다.
 * workspace: position: relative인 업무 영역을 기준으로 표시한다.
 * active: 비활성 업무 탭에서는 모달을 숨기되 입력 컴포넌트 상태는 유지한다.
 * 실제 등록, 삭제 및 저장 처리는 호출하는 업무 화면에서 관리한다.
 *
 * 기존 화면의 DOM 배치와 탭 동작을 유지하기 위해 포털은 사용하지 않는다.
 * 호출자는 workspace 범위와 활성 탭 여부를 알맞게 전달한다.
 */
export default function Modal({
    open,
    title,
    description,
    children,
    footer,
    onClose,
    size = "md",
    scope = "viewport",
    active = true,
    busy = false,
    showClose = true,
    closeOnEscape = true,
    role = "dialog",
    initialFocusRef,
    className,
    overlayClassName,
}: ModalProps) {
    const titleId = useId();
    const descriptionId = useId();
    const panelRef = useRef<HTMLElement>(null);
    const visible = open && active;

    /** 표시 시 포커스를 이동하며 닫힐 때 기존 포커스를 복원한다. */
    useLayoutEffect(() => {
        if (!visible) return;

        const panel = panelRef.current;
        if (!panel) return;

        const previousFocus = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const preferredFocus = initialFocusRef?.current;

        if (preferredFocus && panel.contains(preferredFocus) &&
            !preferredFocus.matches(":disabled") &&
            preferredFocus.getClientRects().length > 0) {
            preferredFocus.focus();
        } else {
            (getFocusableElements(panel)[0] ?? panel).focus();
        }

        return () => {
            const focused = document.activeElement;
            if (previousFocus?.isConnected &&
                previousFocus.getClientRects().length > 0 &&
                (focused === document.body || panel.contains(focused))) {
                previousFocus.focus({ preventScroll: true });
            }
        };
    }, [visible, initialFocusRef]);

    /** ESC 닫기 및 모달 내부 Tab 이동 처리. 저장 중에는 닫기를 제한한다. */
    function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
        if (!visible) return;

        if (event.key === "Escape") {
            event.stopPropagation();
            event.preventDefault();
            if (closeOnEscape && !busy) onClose();
            return;
        }

        if (event.key !== "Tab") return;

        event.stopPropagation();
        const panel = panelRef.current;
        if (!panel) return;

        const elements = getFocusableElements(panel);
        const first = elements[0];
        const last = elements[elements.length - 1];

        if (!first || !last) {
            event.preventDefault();
            panel.focus();
            return;
        }

        const focused = document.activeElement;
        if (!elements.some((element) => element === focused) ||
            (event.shiftKey && focused === first) ||
            (!event.shiftKey && focused === last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
        }
    }

    if (!open) return null;

    const overlayClasses = [
        "modal-overlay",
        "modal-shell-overlay",
        scope === "workspace" ? "modal-overlay-workspace" : undefined,
        overlayClassName,
    ].filter(Boolean).join(" ");

    return (
        <div className={overlayClasses} hidden={!active}>
            <section
                ref={panelRef}
                role={role}
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={description !== undefined ? descriptionId : undefined}
                tabIndex={-1}
                onKeyDown={handleKeyDown}
                className={["modal-container", "modal-shell", `modal-${size}`, className]
                    .filter(Boolean).join(" ")}
            >
                <header className="modal-header">
                    <h2 id={titleId} className="modal-title">{title}</h2>
                    {showClose && (
                        <Button
                            variant="icon"
                            disabled={busy}
                            aria-label="닫기"
                            onClick={onClose}
                        >
                            <span className="modal-close-symbol" aria-hidden="true">×</span>
                        </Button>
                    )}
                </header>
                <div className="modal-body">
                    {description !== undefined && (
                        <div id={descriptionId} className="dialog-description">{description}</div>
                    )}
                    {children}
                </div>
                {footer !== undefined && <footer className="modal-footer">{footer}</footer>}
            </section>
        </div>
    );
}
