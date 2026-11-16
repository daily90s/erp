import type { Department } from "@/features/departments/types";

/**
 * 부서 수정 팝업에 전달할 데이터 및 이벤트
 */
interface DepartmentFormProps {
    mode: "create" | "edit";
    department: Department;
    onChange: (department: Department) => void;
    onClose: () => void;
    onSave: () => void;
    onDelete?: () => void;
}

/**
 * 부서 수정 팝업 컴포넌트
 *
 * 선택한 부서 정보를 입력창에 표시하고,
 * 변경된 값을 부모 컴포넌트에 전달합니다.
 *
 * @param mode - 폼 동작 모드 (create: 등록, edit: 수정)
 * @param department - 등록 또는 수정할 부서 정보
 * @param onChange - 부서 정보 변경 처리 함수
 * @param onClose - 폼 닫기 처리 함수
 * @param onSave - 부서 등록 또는 수정 처리 함수
 * @param onDelete - 부서 삭제 처리 함수
 */
export default function DepartmentForm({
                                           mode,
                                           department,
                                           onChange,
                                           onClose,
                                           onSave,
                                           onDelete,
                                       }: DepartmentFormProps) {
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
            <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">

                {/* 팝업 제목 */}
                <h2 className="mb-6 text-xl font-bold text-slate-800">
                    {mode === "create" ? "부서 등록" : "부서 수정"}
                </h2>

                {/* 부서 코드 입력 */}
                <div className="mb-4">
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                        부서 코드
                    </label>
                    <input
                        type="text"
                        value={department.department_code}
                        onChange={(e) =>
                            onChange({
                                ...department,
                                department_code: e.target.value,
                            })
                        }
                        className="w-full rounded-md border border-slate-300 px-3 py-2"
                    />
                </div>

                {/* 부서명 입력 */}
                <div className="mb-6">
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                        부서명
                    </label>
                    <input
                        type="text"
                        value={department.department_name}
                        onChange={(e) =>
                            onChange({
                                ...department,
                                department_name: e.target.value,
                            })
                        }
                        className="w-full rounded-md border border-slate-300 px-3 py-2"
                    />
                </div>

                {/* 부서 사용 여부 */}
                <div>
                    <label className="mb-2 block text-sm font-medium">
                        사용 여부
                    </label>

                    <div className="flex items-center gap-6">
                        <label className="flex items-center gap-2">
                            <input
                                type="radio"
                                name="use_yn"
                                value="Y"
                                checked={department.use_yn === "Y"}
                                onChange={() =>
                                    onChange({ ...department, use_yn: "Y" })
                                }
                            />
                            사용
                        </label>

                        <label className="flex items-center gap-2">
                            <input
                                type="radio"
                                name="use_yn"
                                value="N"
                                checked={department.use_yn === "N"}
                                onChange={() =>
                                    onChange({ ...department, use_yn: "N" })
                                }
                            />
                            미사용
                        </label>
                    </div>
                </div>

                {/* 팝업 버튼 */}
                <div className="flex items-center justify-between">
                    {/* 수정 모드일 때만 삭제 버튼 표시 */}
                    <div>
                        {mode === "edit" && onDelete && (
                            <button
                                type="button"
                                onClick={onDelete}
                                className="rounded-md bg-red-600 px-4 py-2 text-sm text-white"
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
                            className="rounded-md border border-slate-300 px-4 py-2 text-sm"
                        >
                            취소
                        </button>

                        <button
                            type="button"
                            onClick={onSave}
                            className="rounded-md bg-blue-600 px-4 py-2 text-sm text-white"
                        >
                            저장
                        </button>
                    </div>
                </div>

            </div>
        </div>
    );
}