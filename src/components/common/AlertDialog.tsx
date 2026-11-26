"use client";

import { useEffect } from "react";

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
    useEffect(() => {
        if (!open) return;

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                onClose();
            }
        }

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div
            role="presentation"
    className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40"
    >
    <div
        role="alertdialog"
    aria-modal="true"
    aria-labelledby="alert-dialog-title"
    aria-describedby="alert-dialog-message"
    className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl"
    >
    <h2
        id="alert-dialog-title"
    className="mb-3 text-lg font-semibold text-gray-900"
        >
        {title}
        </h2>

        <p
    id="alert-dialog-message"
    className="mb-6 whitespace-pre-wrap text-sm text-gray-700"
        >
        {message}
        </p>

        <div className="flex justify-end">
    <button
        type="button"
    onClick={onClose}
    autoFocus
    className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
        확인
        </button>
        </div>
        </div>
        </div>
);
}