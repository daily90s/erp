"use client";

import Button from "@/components/common/Button";
import Checkbox from "@/components/common/Checkbox";
import FormField from "@/components/common/FormField";
import Input from "@/components/common/Input";
import Modal from "@/components/common/Modal";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";
import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";

import { useId, useState } from "react";
import type { User } from "../types";

/**
 * 가입된 사용자 계정 수정 팝업 Props
 * - 사용자 계정 생성은 본인 회원가입에서만 가능
 */
interface UserFormProps {
    user: User;
    canUpdate: boolean;
    currentUserId: number | null;
    onClose: () => void;
    onUpdate: (isActive: boolean) => void | Promise<void>;
}

/**
 * 가입 계정 수정 팝업
 *
 * - 사원 정보 및 로그인 아이디는 읽기 전용
 * - 계정 활성화 여부만 변경
 * - 수정 권한이 없는 경우 또는 본인 계정은 상태 변경 차단
 * - 서버에서도 동일한 권한 및 ADMIN 보호 정책을 별도로 검증
 */
export default function UserForm({
    user,
    canUpdate,
    currentUserId,
    onClose,
    onUpdate,
}: UserFormProps) {
    const formId = useId();
    const isWorkspaceActive = useWorkspaceTabActive();

    const isSelf = user.user_id === currentUserId;

    // 인증된 관리자가 다른 사용자 계정을 관리할 때만 상태 변경 허용
    const canChangeActive =
        canUpdate &&
        currentUserId !== null &&
        !isSelf;

    const [isActive, setIsActive] = useState(user.is_active);
    const [saving, setSaving] = useState(false);

    /**
     * 권한 변경으로 상태 수정이 불가능해지면 기존 값으로 복원합니다.
     */
    const activePermissionInputs = [user, canChangeActive] as const;
    const [previousActivePermission, setPreviousActivePermission] =
        useState<typeof activePermissionInputs | null>(null);

    if (
        previousActivePermission === null ||
        previousActivePermission[0] !== user ||
        previousActivePermission[1] !== canChangeActive
    ) {
        setPreviousActivePermission(activePermissionInputs);

        if (!canChangeActive) {
            setIsActive(user.is_active);
        }
    }

    const isDirty = canChangeActive && isActive !== user.is_active;

    // 작업 탭의 변경 및 저장 상태를 기존 공통 정책에 연동
    useWorkspaceTabStatus({ isDirty, isSaving: saving });

    /** 실제 계정 상태가 변경된 경우에만 수정 요청을 수행합니다. */
    async function handleSubmit(
        e: React.FormEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        if (saving || !canChangeActive || !isDirty) {
            return;
        }

        try {
            setSaving(true);
            await onUpdate(isActive);
        } catch {
            // API 오류 안내는 부모 페이지에서 처리합니다.
        } finally {
            setSaving(false);
        }
    }

    return (
        <Modal
            open
            title="사용자 수정"
            onClose={onClose}
            active={isWorkspaceActive}
            busy={saving}
            closeOnEscape={false}
        >
            <form onSubmit={handleSubmit} className="form-stack">

                {/* 인사관리에서 등록한 사원 정보는 읽기 전용 */}
                <FormField id={`${formId}-employee`} label="소속 사원">
                    <Input
                        id={`${formId}-employee`}
                        type="text"
                        value={`${user.employees.employee_number} - ${user.employees.employee_name}`}
                        readOnly
                        className="bg-slate-100"
                    />
                </FormField>

                {/* 계정 생성 이후 로그인 아이디 변경 불가 */}
                <FormField id={`${formId}-login-id`} label="로그인 아이디">
                    <Input
                        id={`${formId}-login-id`}
                        type="text"
                        value={user.login_id}
                        readOnly
                        className="bg-slate-100"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                        등록된 로그인 아이디는 변경할 수 없습니다.
                    </p>
                </FormField>

                {/* 실제 계정 활성화 여부 변경 */}
                <div className="form-field">
                    <label className="form-label">계정 상태</label>

                    <label className="flex items-center gap-2">
                        <Checkbox
                            checked={canChangeActive ? isActive : user.is_active}
                            disabled={saving || !canChangeActive}
                            onChange={(e) => setIsActive(e.target.checked)}
                        />
                        <span className="text-sm text-slate-700">
                            계정 활성화
                        </span>
                    </label>
                </div>

                <div className="form-actions">
                    <Button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        variant="secondary"
                    >
                        취소
                    </Button>

                    {canChangeActive && (
                        <Button
                            type="submit"
                            disabled={saving || !isDirty}
                            variant="primary"
                            className="disabled:opacity-50"
                        >
                            {saving ? "처리 중..." : "수정"}
                        </Button>
                    )}
                </div>
            </form>
        </Modal>
    );
}
