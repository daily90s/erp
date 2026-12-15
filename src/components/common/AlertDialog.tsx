"use client";

import { useLayoutEffect, useId, useRef } from "react";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";

type AlertDialogProps = {
    open: boolean;
    title?: string;
    message: string;
    onClose: () => void;
};

/**
 * 공통 알림 팝업 컴포넌트
 *
 * API 오류 및 일반 안내 메시지를 표시합니다.
 *
 * @param open - 팝업 표시 여부
 * @param title - 팝업 제목
 * @param message - 표시할 메시지
 * @param onClose - 팝업 닫기 함수
 */
export default function AlertDialog({
                                        open,
                                        title = "알림",
                                        message,
                                        onClose,
                                    }: AlertDialogProps) {
    // 활성 업무 화면에서만 전역 이벤트 처리
    const isWorkspaceActive = useWorkspaceTabActive();

    const titleId = useId();
    const messageId = useId();
    const confirmButtonRef = useRef<HTMLButtonElement>(null);

    useLayoutEffect(() => {
        if (open && isWorkspaceActive) {
            confirmButtonRef.current?.focus();
        }
    }, [open, isWorkspaceActive]);

    useLayoutEffect(() => {
        if (!open || !isWorkspaceActive) return;

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                onClose();
            }
        }

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [open, onClose, isWorkspaceActive]);

    if (!open) return null;

    return (
        <div
            role="presentation"
    className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40"
    >
    <div
        role="alertdialog"
    aria-modal="true"
    aria-labelledby={titleId}
    aria-describedby={messageId}
    className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl"
    >
    <h2
        id={titleId}
    className="mb-3 text-lg font-semibold text-gray-900"
        >
        {title}
        </h2>

        <p
    id={messageId}
    className="mb-6 whitespace-pre-wrap text-sm text-gray-700"
        >
        {message}
        </p>

        <div className="flex justify-end">
    <button
        type="button"
    onClick={onClose}
    ref={confirmButtonRef}
    className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
        확인
        </button>
        </div>
        </div>
        </div>
);
}
