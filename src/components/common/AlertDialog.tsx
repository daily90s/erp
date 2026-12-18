"use client";

import { useRef } from "react";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";
import Button from "./Button";
import Modal from "./Modal";

export interface AlertDialogProps {
    open: boolean;
    title?: string;
    message: string;
    onClose: () => void;
}

/**
 * API 오류 및 안내 메시지를 표시하는 확인 전용 팝업.
 * 기존 호출 규격과 활성 워크스페이스 확인을 유지한다.
 */
export default function AlertDialog({
    open,
    title = "알림",
    message,
    onClose,
}: AlertDialogProps) {
    const isWorkspaceActive = useWorkspaceTabActive();
    const confirmButtonRef = useRef<HTMLButtonElement>(null);

    return (
        <Modal
            open={open}
            active={isWorkspaceActive}
            title={title}
            description={message}
            onClose={onClose}
            role="alertdialog"
            size="sm"
            showClose={false}
            overlayClassName="modal-overlay-priority"
            initialFocusRef={confirmButtonRef}
            footer={<Button onClick={onClose} ref={confirmButtonRef}>확인</Button>}
        />
    );
}
