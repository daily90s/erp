"use client";

import UnsavedChangesDialog from "@/components/common/UnsavedChangesDialog";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";

interface UserRoleChangeConfirmModalProps {
    open: boolean;
    saving: boolean;
    onCancel: () => void;
    onDiscard: () => void;
    onSave: () => Promise<void>;
}

/** 미저장 변경사항 확인 UI는 공통화하고 실제 저장 및 이동 처리는 부모에 위임한다. */
export default function UserRoleChangeConfirmModal({
    open, saving, onCancel, onDiscard, onSave,
}: UserRoleChangeConfirmModalProps) {
    const active = useWorkspaceTabActive();
    return (
        <UnsavedChangesDialog
            open={open}
            saving={saving}
            active={active}
            message="다른 사용자를 선택하기 전에 변경사항을 저장하시겠습니까?"
            onCancel={onCancel}
            onDiscard={onDiscard}
            onSave={onSave}
        />
    );
}
