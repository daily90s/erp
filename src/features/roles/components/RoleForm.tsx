"use client";

import { useState } from "react";
import type {
    Role,
    CreateRoleRequest,
    UpdateRoleRequest,
} from "../types";

interface RoleFormProps {
    role: Role | null;
    onClose: () => void;
    onCreate: (data: CreateRoleRequest) => Promise<void>;
    onUpdate: (
        roleId: number,
        data: UpdateRoleRequest
    ) => Promise<void>;
}

/**
 * 권한 등록 및 수정 모달
 */
export default function RoleForm({
                                     role,
                                     onClose,
                                     onCreate,
                                     onUpdate,
                                 }: RoleFormProps) {

    const [roleCode, setRoleCode] = useState(role?.role_code ?? "");
    const [roleName, setRoleName] = useState(role?.role_name ?? "");
    const [saving, setSaving] = useState(false);

    const isEdit = role !== null;

    /**
     * 권한 등록 및 수정 실행
     */
    async function handleSubmit(
        e: React.SubmitEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        if (!roleCode.trim() || !roleName.trim()) {
            alert("권한 코드와 권한명을 입력해 주세요.");
            return;
        }

        setSaving(true);

        try {
            const data = {
                role_code: roleCode.trim(),
                role_name: roleName.trim(),
            };

            if (role) {
                await onUpdate(role.role_id, data);
            } else {
                await onCreate(data);
            }
        } catch (error) {
            alert(
                error instanceof Error
                    ? error.message
                    : "저장 중 오류가 발생했습니다."
            );
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="modal-overlay">
            <div className="modal-container">

                {/* 팝업 제목 */}
                <div className="modal-header">
                    <h2 className="modal-title">
                        {isEdit ? "권한 수정" : "권한 등록"}
                    </h2>

                    <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="modal-close"
                        aria-label="닫기"
                    >
                        ×
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="form-stack">

                    {/* 권한 코드 */}
                    <div className="form-field">
                        <label
                            htmlFor="role-code"
                            className="form-label"
                        >
                            권한 코드
                        </label>

                        <input
                            id="role-code"
                            type="text"
                            value={roleCode}
                            onChange={(e) =>
                                setRoleCode(e.target.value)
                            }
                            maxLength={50}
                            required
                            className="form-input"
                        />
                    </div>

                    {/* 권한명 */}
                    <div className="form-field">
                        <label
                            htmlFor="role-name"
                            className="form-label"
                        >
                            권한명
                        </label>

                        <input
                            id="role-name"
                            type="text"
                            value={roleName}
                            onChange={(e) =>
                                setRoleName(e.target.value)
                            }
                            maxLength={100}
                            required
                            className="form-input"
                        />
                    </div>

                    {/* 하단 버튼 */}
                    <div className="form-actions">

                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="btn-secondary"
                        >
                            취소
                        </button>

                        <button
                            type="submit"
                            disabled={saving}
                            className="btn-primary"
                        >
                            {saving ? "저장 중..." : "저장"}
                        </button>

                    </div>
                </form>
            </div>
        </div>
    );
}