import { useId } from "react";
import type { Department } from "@/features/departments/types";

/**
 * 부서 등록 / 수정 팝업에 전달할 데이터 및 이벤트
 */
interface DepartmentFormProps {
    saving: boolean;
    isAdmin?: boolean;
    mode: "create" | "edit";
    department: Department;
    canUpdate: boolean;
    canDelete: boolean;
    onChange: (department: Department) => void;
    onClose: () => void;
    onSave: () => void;
    onDelete?: () => void;
}

/**
 * 부서 등록 / 수정 팝업 컴포넌트
 *
 * 선택한 부서 정보를 입력창에 표시하고,
 * 변경된 값을 부모 컴포넌트에 전달합니다.
 *
 * 상세 기능 권한에 따라 입력 필드 및 버튼을 제어합니다.
 *
 * @param mode - 폼 동작 모드 (create: 등록, edit: 수정)
 * @param department - 등록 또는 수정할 부서 정보
 * @param canUpdate - 부서 수정 권한 보유 여부
 * @param canDelete - 부서 삭제 권한 보유 여부
 * @param onChange - 부서 정보 변경 처리 함수
 * @param onClose - 폼 닫기 처리 함수
 * @param onSave - 부서 등록 또는 수정 처리 함수
 * @param onDelete - 부서 삭제 처리 함수
 */
export default function DepartmentForm({
                                           saving,
                                           isAdmin = false,
                                           mode,
                                           department,
                                           canUpdate,
                                           canDelete,
                                           onChange,
                                           onClose,
                                           onSave,
                                           onDelete,
                                       }: DepartmentFormProps) {

    // 등록 모드 또는 수정 권한 보유 시 입력 및 저장 허용
    const canEditFields = mode === "create" || canUpdate;
    const radioId = useId();

    return (
        <div className="modal-overlay">
            <div className="modal-container">

                {/* 팝업 제목 */}
                <div className="modal-header">
                    <h2 className="modal-title">
                        {mode === "create"
                            ? "부서 등록"
                            : canUpdate
                                ? "부서 수정"
                                : "부서 상세"}
                    </h2>
                </div>

                {/* 입력 필드 영역 */}
                <div className="form-stack">

                    {/* 부서 코드 입력 */}
                    <div className="form-field">
                        <label className="form-label">
                            부서 코드
                        </label>

                        <input
                            type="text"
                            value={department.department_code}
                            readOnly={saving || !canEditFields}
                            onChange={(e) =>
                                onChange({
                                    ...department,
                                    department_code: e.target.value,
                                })
                            }
                            className="form-input"
                        />
                    </div>

                    {/* 부서명 입력 */}
                    <div className="form-field">
                        <label className="form-label">
                            부서명
                        </label>

                        <input
                            type="text"
                            value={department.department_name}
                            readOnly={saving || !canEditFields}
                            onChange={(e) =>
                                onChange({
                                    ...department,
                                    department_name: e.target.value,
                                })
                            }
                            className="form-input"
                        />
                    </div>

                    {/* 부서 사용 여부 */}
                    <div className="form-field">
                        <label className="form-label">
                            사용 여부
                        </label>

                        <div className="flex items-center gap-6">

                            <label className="flex items-center gap-2">
                                <input
                                    type="radio"
                                    name={`${radioId}-use_yn`}
                                    value="Y"
                                    checked={department.use_yn === "Y"}
                                    disabled={saving || !canEditFields}
                                    onChange={() =>
                                        onChange({
                                            ...department,
                                            use_yn: "Y",
                                        })
                                    }
                                />
                                사용
                            </label>

                            <label className="flex items-center gap-2">
                                <input
                                    type="radio"
                                    name={`${radioId}-use_yn`}
                                    value="N"
                                    checked={department.use_yn === "N"}
                                    disabled={saving || !canEditFields}
                                    onChange={() =>
                                        onChange({
                                            ...department,
                                            use_yn: "N",
                                        })
                                    }
                                />
                                미사용
                            </label>

                        </div>
                    </div>

                    {/* 시스템 관리 권한은 ADMIN 수정 화면에만 표시 */}
                    {mode === "edit" && isAdmin && (
                        <div className="form-field">
                            <label className="form-label">시스템 관리 권한</label>
                            <div className="flex items-center gap-6">
                                {[true, false].map(value => (
                                    <label key={String(value)} className="flex items-center gap-2">
                                        <input type="radio" name={`${radioId}-is_system_mgr`}
                                            checked={department.is_system_mgr === value}
                                            disabled={saving || !canUpdate || department.is_system_mgr === undefined}
                                            onChange={() => onChange({ ...department, is_system_mgr: value })} />
                                        {value ? "허용" : "미허용"}
                                    </label>
                                ))}
                            </div>
                            <p className="text-xs text-slate-500">활성 부서의 소속 사용자에게 시스템 관리 권한을 허용합니다.</p>
                        </div>
                    )}

                    {/* 팝업 버튼 */}
                    <div className="form-actions justify-between">

                        {/* 수정 모드 및 삭제 권한 보유 시 삭제 버튼 표시 */}
                        <div>
                            {mode === "edit" && canDelete && onDelete && (
                                <button
                                    type="button"
                                    onClick={onDelete}
                                    disabled={saving}
                                    className="btn-danger"
                                >
                                    삭제
                                </button>
                            )}
                        </div>

                        {/* 취소 / 저장 버튼 */}
                        <div className="flex gap-2">

                            <button
                                type="button"
                                onClick={onClose}
                                    disabled={saving}
                                className="btn-secondary"
                            >
                                취소
                            </button>

                            {/* 등록 모드 또는 수정 권한 보유 시 저장 버튼 표시 */}
                            {canEditFields && (
                                <button
                                    type="button"
                                    onClick={onSave}
                                    disabled={saving}
                                    className="btn-primary"
                                >
                                    저장
                                </button>
                            )}

                        </div>
                    </div>

                </div>
            </div>
        </div>
    );
}
