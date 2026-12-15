"use client";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import { useRef, useState } from "react";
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
    canUpdateStatus: boolean;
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
 * - 권한 유형 표시
 * - 권한명 및 설명 입력
 * - 권한 사용 상태 설정
 */
export default function RoleForm({
                                     role,
                                     canCreate,
                                     canUpdate,
                                     canUpdateStatus,
                                     onClose,
                                     onCreate,
                                     onUpdate,
                                 }: RoleFormProps) {

    // 권한 코드
    const [roleCode, setRoleCode] = useState(
        role?.role_code ?? ""
    );

    // 권한명
    const [roleName, setRoleName] = useState(
        role?.role_name ?? ""
    );

    // 권한 설명
    const [roleDescription, setRoleDescription] =
        useState(role?.role_description ?? "");

    // 권한 사용 상태
    const [useYn, setUseYn] = useState<"Y" | "N">(
        role?.use_yn === "N" ? "N" : "Y"
    );

    /// 중복 저장 방지
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);

    // 수정 모드 여부
    const isEdit = role !== null;

    // 시스템 권한 여부
    const isSystemRole =
        (role?.is_system ?? false) ||
        role?.role_code === "ADMIN" ||
        role?.role_code === "USER";

    // 권한 코드 입력 가능 여부
    const canEditRoleCode =
        !isEdit && canCreate;

    // 권한명 및 설명 입력 가능 여부
    const canEditInfo = isEdit
        ? canUpdate
        : canCreate;

    // 사용 상태 변경 가능 여부
    const canEditStatus = isEdit
        ? canUpdateStatus && !isSystemRole
        : canCreate && canUpdateStatus;

    // 권한 정보 변경 여부
    const isInfoChanged =
        role !== null &&
        (
            roleName.trim() !== role.role_name ||
            (roleDescription.trim() || null) !==
            (role.role_description ?? null)
        );

    // 사용 상태 변경 여부
    const isStatusChanged =
        role !== null &&
        useYn !== role.use_yn;

    // 현재 작업에 대한 저장 권한
    const canSave = isEdit
        ? (
            (canEditInfo || canEditStatus) &&
            (!isInfoChanged || canEditInfo) &&
            (!isStatusChanged || canEditStatus) &&
            (isInfoChanged || isStatusChanged)
        )
        : canCreate &&
        (useYn === "Y" || canEditStatus);

    useWorkspaceTabStatus({ isDirty: isEdit ? (canEditInfo && isInfoChanged) || (canEditStatus && isStatusChanged) : canCreate && (roleCode !== "" || roleName !== "" || roleDescription !== "" || useYn !== "Y"), isSaving: saving });


    /**
     * 권한 등록 및 수정 실행
     *
     * - 정보 수정 및 상태 변경 권한 개별 검사
     * - 변경된 항목에 대한 권한 확인
     * - 시스템 권한 상태 변경 방지
     * - 비활성 상태 변경 확인
     * - 중복 저장 방지
     */
    async function handleSubmit(
        e: React.SubmitEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        // 중복 저장 방지
        if (savingRef.current) {
            return;
        }

        // 현재 작업에 대한 저장 권한 확인
        if (!canSave) {
            return;
        }

        // 권한 코드 정리
        const normalizedRoleCode = role
            ? role.role_code
            : roleCode.trim();

        // 권한명 정리
        const normalizedRoleName = canEditInfo
            ? roleName.trim()
            : role?.role_name ?? "";

        // 권한 설명 정리
        const normalizedRoleDescription =
            roleDescription.trim() || null;

        // 필수 입력값 확인
        if (!normalizedRoleCode || !normalizedRoleName) {
            alert("권한 코드와 권한명을 입력해 주세요.");
            return;
        }

        // 권한 코드 길이 검증
        if (normalizedRoleCode.length > 50) {
            alert("권한 코드는 50자 이하로 입력해 주세요.");
            return;
        }

        // 권한명 길이 검증
        if (normalizedRoleName.length > 100) {
            alert("권한명은 100자 이하로 입력해 주세요.");
            return;
        }

        // 권한 설명 길이 검증
        if (
            normalizedRoleDescription &&
            normalizedRoleDescription.length > 500
        ) {
            alert("권한 설명은 500자 이하로 입력해 주세요.");
            return;
        }

        // 시스템 권한 코드 등록 방지
        if (
            !isEdit &&
            ["ADMIN", "USER"].includes(
                normalizedRoleCode.toUpperCase()
            )
        ) {
            alert("시스템 권한 코드는 사용할 수 없습니다.");
            return;
        }

        // 정보 수정 권한 확인
        if (isEdit && isInfoChanged && !canEditInfo) {
            alert("권한 정보 수정 권한이 없습니다.");
            return;
        }

        // 상태 변경 권한 확인
        if (isEdit && isStatusChanged && !canEditStatus) {
            alert("권한 상태 변경 권한이 없습니다.");
            return;
        }

        // 비활성 권한 등록 권한 확인
        if (!isEdit && useYn === "N" && !canEditStatus) {
            alert("권한 상태 변경 권한이 없습니다.");
            return;
        }

        // 기존 권한 비활성화 확인
        if (
            role &&
            role.use_yn === "Y" &&
            useYn === "N"
        ) {
            const confirmed = window.confirm(
                "권한을 비활성화하면 해당 권한을 통해 부여되는 " +
                "메뉴 및 상세 기능 권한을 사용할 수 없게 됩니다.\n\n" +
                "기존 권한 부여 및 상속 관계는 유지됩니다.\n\n" +
                "계속 진행하시겠습니까?"
            );

            if (!confirmed) {
                return;
            }
        }

        savingRef.current = true;
        setSaving(true);

        try {

            if (role) {

                // 권한 수정 요청 데이터
                const data: UpdateRoleRequest = {
                    role_code: role.role_code,
                    role_name: isInfoChanged
                        ? normalizedRoleName
                        : role.role_name,
                };

                // 정보 변경 시 설명 전달
                if (isInfoChanged) {
                    data.role_description =
                        normalizedRoleDescription;
                }

                // 상태 변경 시에만 상태 전달
                if (isStatusChanged) {
                    data.use_yn = useYn;
                }

                await onUpdate(role.role_id, data);

            } else {

                // 권한 등록 요청 데이터
                const data: CreateRoleRequest = {
                    role_code: normalizedRoleCode,
                    role_name: normalizedRoleName,
                    role_description:
                    normalizedRoleDescription,
                    use_yn: useYn,
                };

                await onCreate(data);
            }

        } catch (error) {

            alert(
                error instanceof Error
                    ? error.message
                    : "저장 중 오류가 발생했습니다."
            );

        } finally {
            savingRef.current = false;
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

                <form
                    onSubmit={handleSubmit}
                    className="form-stack"
                >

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
                            readOnly={!canEditRoleCode}
                            disabled={saving}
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

                        {/* 수정 모드 권한 코드 안내 */}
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
                            readOnly={!canEditInfo}
                            disabled={saving}
                            onChange={(e) =>
                                setRoleName(e.target.value)
                            }
                            maxLength={100}
                            required
                            className="form-input"
                        />

                    </div>

                    {/* 권한 유형 및 사용 상태 */}
                    <div className="grid grid-cols-2 gap-4">

                        {/* 권한 유형 */}
                        <div className="form-field">

                            <label
                                htmlFor="role-type"
                                className="form-label"
                            >
                                권한 유형
                            </label>

                            <input
                                id="role-type"
                                type="text"
                                value={
                                    isSystemRole
                                        ? "시스템 권한"
                                        : "업무 권한"
                                }
                                readOnly
                                className="form-input bg-slate-100"
                            />

                        </div>

                        {/* 사용 상태 */}
                        <div className="form-field">

                            <label
                                htmlFor="role-status"
                                className="form-label"
                            >
                                사용 상태
                            </label>

                            <select
                                id="role-status"
                                value={useYn}
                                disabled={
                                    saving || !canEditStatus
                                }
                                onChange={(e) =>
                                    setUseYn(
                                        e.target.value === "N"
                                            ? "N"
                                            : "Y"
                                    )
                                }
                                className={`form-input ${
                                    !canEditStatus
                                        ? "bg-slate-100"
                                        : ""
                                }`}
                            >
                                <option value="Y">
                                    활성
                                </option>

                                <option value="N">
                                    비활성
                                </option>
                            </select>

                        </div>

                    </div>

                    {/* 권한 설명 */}
                    <div className="form-field">

                        <label
                            htmlFor="role-description"
                            className="form-label"
                        >
                            권한 설명
                        </label>

                        <textarea
                            id="role-description"
                            value={roleDescription}
                            readOnly={!canEditInfo}
                            disabled={saving}
                            onChange={(e) =>
                                setRoleDescription(
                                    e.target.value
                                )
                            }
                            rows={4}
                            maxLength={500}
                            placeholder="권한에 대한 설명을 입력해 주세요."
                            className="form-input resize-none"
                        />

                        {/* 권한 설명 입력 글자 수 */}
                        <p className="text-right text-xs text-slate-500">
                            {roleDescription.length} / 500
                        </p>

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

                        {/* 등록, 정보 수정 또는 상태 변경 권한 보유 시 표시 */}
                        {(
                            isEdit
                                ? canEditInfo || canEditStatus
                                : canCreate
                        ) && (
                            <button
                                type="submit"
                                disabled={saving || !canSave}
                                className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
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
