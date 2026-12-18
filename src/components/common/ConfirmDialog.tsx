"use client";

import { useRef, type ReactNode } from "react";
import Button from "./Button";
import Modal, { type ModalScope } from "./Modal";

export interface ConfirmDialogProps {
    open: boolean;
    title: string;
    message: ReactNode;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
    loading?: boolean;
    active?: boolean;
    scope?: ModalScope;
    onCancel: () => void;
    onConfirm: () => void | Promise<void>;
}

/**
 * 확인 및 취소 작업용 팝업.
 * 저장 중에는 닫기와 중복 클릭을 제한하며, 성공/실패 및 종료 처리는 호출자가 결정한다.
 */
export default function ConfirmDialog({
    open,
    title,
    message,
    confirmText = "확인",
    cancelText = "취소",
    danger = false,
    loading = false,
    active = true,
    scope = "viewport",
    onCancel,
    onConfirm,
}: ConfirmDialogProps) {
    const cancelRef = useRef<HTMLButtonElement>(null);

    return (
        <Modal
            open={open}
            active={active}
            title={title}
            description={message}
            onClose={onCancel}
            role="alertdialog"
            size="sm"
            scope={scope}
            busy={loading}
            initialFocusRef={cancelRef}
            footer={
                <>
                    <Button variant="secondary" disabled={loading} onClick={onCancel} ref={cancelRef}>
                        {cancelText}
                    </Button>
                    <Button
                        variant={danger ? "danger-solid" : "primary"}
                        loading={loading}
                        loadingText="처리 중..."
                        onClick={() => void onConfirm()}
                    >
                        {confirmText}
                    </Button>
                </>
            }
        />
    );
}
