"use client";

import { useState } from "react";
import type {
    Role,
    CreateRoleRequest,
    UpdateRoleRequest,
} from "../types";

/**
 * 권한 등록 및 수정 팝업 Props
 */
interface RoleFormProps {
    role: Role | null;
    canCreate: boolean;
    canUpdate: boolean;
    onClose: () => void;
    onCreate: (data: CreateRoleRequest) => Promise<void>;
    onUpdate: (
        roleId: number,
        data: UpdateRoleRequest
    ) => Promise<void>;
}

/**
 * 권한 등록 및 수정 모달
 *
 * - 상세 기능 권한에 따른 등록 및 수정 제어
 * - 등록된 권한 코드 변경 방지
 * - 권한명 수정
 */
export default function RoleForm({
                                     role,
                                     canCreate,
                                     canUpdate,
                                     onClose,
                                     onCreate,
                                     onUpdate,
                                 }: RoleFormProps) {

    // 권한 입력 상태
    const [roleCode, setRoleCode] = useState(
        role?.role_code ?? ""
    );

    const [roleName, setRoleName] = useState(
        role?.role_name ?? ""
    );

    // 중복 저장 방지
    const [saving, setSaving] = useState(false);

    // 수정 모드 여부
    const isEdit = role !== null;

    // 현재 작업에 대한 저장 권한
    const canSave = isEdit ? canUpdate : canCreate;

    // 권한 코드 입력 가능 여부
    const canEditRoleCode = !isEdit && canCreate;

    /**
     * 권한 등록 및 수정 실행
     */
    async function handleSubmit(
        e: React.SubmitEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        // 중복 저장 방지
        if (saving) return;

        // 등록 또는 수정 권한 확인
        if (!canSave) {
            alert("해당 작업을 수행할 권한이 없습니다.");
            return;
        }

        // 수정 모드에서는 기존 권한 코드 유지
        const normalizedRoleCode = role
            ? role.role_code
            : roleCode.trim();

        const normalizedRoleName = roleName.trim();

        // 필수 입력값 확인
        if (!normalizedRoleCode || !normalizedRoleName) {
            alert("권한 코드와 권한명을 입력해 주세요.");
            return;
        }

        setSaving(true);

        try {

            // 권한 등록 및 수정 요청 데이터
            const data = {
                role_code: normalizedRoleCode,
                role_name: normalizedRoleName,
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
                            value={
                                role
                                    ? role.role_code
                                    : roleCode
                            }
                            readOnly={!canEditRoleCode}
                            onChange={(e) =>
                                setRoleCode(e.target.value)
                            }
                            maxLength={50}
                            required
                            className={`form-input ${
                                !canEditRoleCode
                                    ? "bg-slate-100"
                                    : ""
                            }`}
                        />

                        {/* 수정 모드에서는 권한 코드 변경 불가 */}
                        {isEdit && (
                            <p className="mt-1 text-xs text-slate-500">
                                등록된 권한 코드는 변경할 수 없습니다.
                            </p>
                        )}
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
                            readOnly={!canSave}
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

                        {/* 등록 또는 수정 권한 보유 시 표시 */}
                        {canSave && (
                            <button
                                type="submit"
                                disabled={saving}
                                className="btn-primary"
                            >
                                {saving ? "저장 중..." : "저장"}
                            </button>
                        )}

                    </div>
                </form>
            </div>
        </div>
    );
}