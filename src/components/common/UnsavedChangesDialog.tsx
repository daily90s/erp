"use client";

import { useRef } from "react";
import Button from "./Button";
import Modal, { type ModalScope } from "./Modal";

export interface UnsavedChangesDialogProps {
    open: boolean;
    saving: boolean;
    active?: boolean;
    scope?: ModalScope;
    message?: string;
    onCancel: () => void;
    onDiscard: () => void;
    onSave: () => void | Promise<void>;
}

/**
 * 미저장 변경사항 확인 팝업.
 * 역할 변경/사용자 선택 등에 공통 활용하며 실제 저장 및 이동은 호출자가 담당한다.
 */
export default function UnsavedChangesDialog({
    open,
    saving,
    active = true,
    scope = "viewport",
    message = "다른 항목으로 이동하기 전에 변경사항을 저장하시겠습니까?",
    onCancel,
    onDiscard,
    onSave,
}: UnsavedChangesDialogProps) {
    const cancelRef = useRef<HTMLButtonElement>(null);

    return (
        <Modal
            open={open}
            active={active}
            title="변경사항 확인"
            description={
                <div className="message-box message-warning">
                    <strong>저장하지 않은 변경사항이 있습니다.</strong>
                    <p className="dialog-detail">{message}</p>
                </div>
            }
            size="md"
            scope={scope}
            role="alertdialog"
            busy={saving}
            onClose={onCancel}
            initialFocusRef={cancelRef}
            footer={
                <>
                    <Button variant="secondary" disabled={saving} onClick={onCancel} ref={cancelRef}>
                        취소
                    </Button>
                    <Button variant="secondary" disabled={saving} onClick={onDiscard}>
                        저장하지 않음
                    </Button>
                    <Button loading={saving} loadingText="저장 중..." onClick={() => void onSave()}>
                        저장
                    </Button>
                </>
            }
        />
    );
}
