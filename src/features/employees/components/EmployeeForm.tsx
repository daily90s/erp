"use client";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import { useEffect, useState } from "react";
import { getDepartmentReferencesApi } from "@/features/departments/api";
import type { DepartmentReference } from "@/features/departments/types";
import type { Employee } from "@/features/employees/types";

/**
 * 사원 등록 및 수정 팝업 Props
 */
interface EmployeeFormProps {
    employee?: Employee | null;
    canCreate: boolean;
    canUpdate: boolean;
    canReadPersonal: boolean;
    canUpdatePersonal: boolean;
    onClose: () => void;
    onSave: (
        employeeNumber: string,
        employeeName: string,
        departmentId: number,
        email: string | null | undefined,
        mobilePhone: string | null | undefined,
        birthDate: string | null | undefined,
        hireDate: string,
        employmentStatus: string
    ) => void | Promise<void>;
}

/**
 * 사원 등록 및 수정 팝업
 *
 * 상세 기능 권한에 따라 개인정보 표시 및
 * 입력 가능 여부를 제어합니다.
 */
export default function EmployeeForm({
                                         employee,
                                         canCreate,
                                         canUpdate,
                                         canReadPersonal,
                                         canUpdatePersonal,
                                         onClose,
                                         onSave,
                                     }: EmployeeFormProps) {

    // 등록 모드 여부
    const isCreate = !employee;

    // 등록 또는 수정 가능 여부
    const canSave = isCreate ? canCreate : canUpdate;

    // 개인정보 입력 필드 표시 여부
    const showPersonalFields = isCreate
        ? canCreate
        : canReadPersonal || canUpdatePersonal;

    // 개인정보 입력 가능 여부
    const canEditPersonal = isCreate
        ? canCreate
        : canUpdate && canUpdatePersonal;

    // 사원 기본 정보 입력 상태
    const [employeeNumber, setEmployeeNumber] = useState(
        employee?.employee_number ?? ""
    );

    const [employeeName, setEmployeeName] = useState(
        employee?.employee_name ?? ""
    );

    const [departmentId, setDepartmentId] = useState(
        employee?.department_id?.toString() ?? ""
    );

    // 개인정보 입력 상태
    // 전체 조회 권한이 없는 경우 기존 값을 사용하지 않음
    const [email, setEmail] = useState(
        canReadPersonal ? employee?.email ?? "" : ""
    );

    const [mobilePhone, setMobilePhone] = useState(
        canReadPersonal ? employee?.mobile_phone ?? "" : ""
    );

    const [birthDate, setBirthDate] = useState(
        canReadPersonal
            ? employee?.birth_date?.slice(0, 10) ?? ""
            : ""
    );

    // 개인정보 변경 여부
    const [emailChanged, setEmailChanged] = useState(false);
    const [mobilePhoneChanged, setMobilePhoneChanged] = useState(false);
    const [birthDateChanged, setBirthDateChanged] = useState(false);

    const [hireDate, setHireDate] = useState(
        employee?.hire_date?.slice(0, 10) ?? ""
    );

    const [employmentStatus, setEmploymentStatus] = useState(
        employee?.employment_status ?? "재직"
    );

    // 중복 저장 방지
    const [saving, setSaving] = useState(false);

    const isBasicDirty = canSave && (
        employeeNumber !== (employee?.employee_number ?? "") ||
        employeeName !== (employee?.employee_name ?? "") ||
        departmentId !== (employee?.department_id?.toString() ?? "") ||
        hireDate !== (employee?.hire_date?.slice(0, 10) ?? "") ||
        employmentStatus !== (employee?.employment_status ?? "재직")
    );
    const isPersonalDirty = canEditPersonal && (
        (emailChanged && email !== (canReadPersonal ? employee?.email ?? "" : "")) ||
        (mobilePhoneChanged && mobilePhone !== (canReadPersonal ? employee?.mobile_phone ?? "" : "")) ||
        (birthDateChanged && birthDate !== (canReadPersonal ? employee?.birth_date?.slice(0, 10) ?? "" : ""))
    );

    useWorkspaceTabStatus({ isDirty: isBasicDirty || isPersonalDirty, isSaving: saving });


    // 부서 목록 상태
    const [departments, setDepartments] = useState<DepartmentReference[]>([]);

    /**
     * 수정 중 개인정보 조회 권한이 변경된 경우
     * 기존 개인정보 입력 상태 초기화
     */
    useEffect(() => {
        if (!isCreate) {
            setEmail(
                canReadPersonal ? employee?.email ?? "" : ""
            );

            setMobilePhone(
                canReadPersonal ? employee?.mobile_phone ?? "" : ""
            );

            setBirthDate(
                canReadPersonal
                    ? employee?.birth_date?.slice(0, 10) ?? ""
                    : ""
            );

            setEmailChanged(false);
            setMobilePhoneChanged(false);
            setBirthDateChanged(false);
        }
    }, [isCreate, canReadPersonal, employee]);

    /**
     * 개인정보 수정 권한이 제거된 경우
     * 변경 중인 개인정보를 기존 조회 가능 상태로 복원
     */
    useEffect(() => {
        if (!isCreate && !canUpdatePersonal) {
            setEmail(
                canReadPersonal ? employee?.email ?? "" : ""
            );

            setMobilePhone(
                canReadPersonal ? employee?.mobile_phone ?? "" : ""
            );

            setBirthDate(
                canReadPersonal
                    ? employee?.birth_date?.slice(0, 10) ?? ""
                    : ""
            );

            setEmailChanged(false);
            setMobilePhoneChanged(false);
            setBirthDateChanged(false);
        }
    }, [isCreate, canUpdatePersonal, canReadPersonal, employee]);

    /**
     * 등록 및 수정 팝업 진입 시 부서 목록 조회
     */
    useEffect(() => {
        async function loadDepartments() {
            try {
                const data = await getDepartmentReferencesApi();
                setDepartments(data);
            } catch (error) {
                console.error("부서 목록 조회 오류:", error);

                alert(
                    error instanceof Error
                        ? error.message
                        : "부서 목록 조회 중 오류가 발생했습니다."
                );
            }
        }

        void loadDepartments();
    }, []);

    /**
     * 개인정보 저장값 결정
     *
     * 등록 모드:
     * - 입력값이 없으면 null
     *
     * 수정 모드:
     * - 수정 권한 없음: undefined
     * - 변경하지 않은 값: undefined
     * - 변경한 값: 입력값
     * - 전체 조회 권한이 있는 상태에서 값을 지운 경우: null
     * - 전체 조회 권한 없이 빈 값을 입력한 경우: undefined
     */
    function getPersonalSaveValue(
        value: string,
        changed: boolean
    ): string | null | undefined {

        const normalizedValue = value.trim();

        if (isCreate) {
            return canCreate
                ? normalizedValue || null
                : undefined;
        }

        // 개인정보 수정 권한이 없으면 요청에서 제외
        if (!canEditPersonal) {
            return undefined;
        }

        // 변경하지 않은 개인정보는 기존 값 유지
        if (!changed) {
            return undefined;
        }

        // 새로운 개인정보 입력
        if (normalizedValue) {
            return normalizedValue;
        }

        // 기존 개인정보를 조회할 수 있는 경우에만
        // 빈 값을 명시적인 삭제로 처리
        return canReadPersonal ? null : undefined;
    }

    /**
     * 사원 등록 및 수정 실행
     */
    async function handleSubmit(
        e: React.FormEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        if (saving) return;

        // 등록 또는 수정 권한 확인
        if (!canSave) {
            alert("해당 작업을 수행할 권한이 없습니다.");
            return;
        }

        if (!departmentId) {
            alert("소속 부서를 선택해주세요.");
            return;
        }

        try {
            setSaving(true);

            await onSave(
                employeeNumber.trim(),
                employeeName.trim(),
                Number(departmentId),
                getPersonalSaveValue(email, emailChanged),
                getPersonalSaveValue(mobilePhone, mobilePhoneChanged),
                getPersonalSaveValue(birthDate, birthDateChanged),
                hireDate,
                employmentStatus
            );
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="modal-overlay">
            <div className="modal-container modal-container">

                {/* 팝업 제목 */}
                <div className="modal-header">
                    <h2 className="modal-title">
                        {employee ? "사원 수정" : "사원 등록"}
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

                    {/* 사번 */}
                    <div className="form-field">
                        <label className="form-label">
                            사번 *
                        </label>

                        <input
                            type="text"
                            required
                            maxLength={20}
                            value={employeeNumber}
                            readOnly={saving || !canSave}
                            onChange={(e) => setEmployeeNumber(e.target.value)}
                            className="form-input"
                        />
                    </div>

                    {/* 사원명 */}
                    <div className="form-field">
                        <label className="form-label">
                            사원명 *
                        </label>

                        <input
                            type="text"
                            required
                            maxLength={100}
                            value={employeeName}
                            readOnly={saving || !canSave}
                            onChange={(e) => setEmployeeName(e.target.value)}
                            className="form-input"
                        />
                    </div>

                    {/* 생년월일 */}
                    {showPersonalFields && (
                        <div className="form-field">
                            <label className="form-label">
                                생년월일
                            </label>

                            <input
                                type="date"
                                value={
                                    isCreate || canReadPersonal || birthDateChanged
                                        ? birthDate
                                        : ""
                                }
                                readOnly={saving || !canEditPersonal}
                                onChange={(e) => {
                                    setBirthDate(e.target.value);
                                    setBirthDateChanged(true);
                                }}
                                className="form-input"
                            />
                        </div>
                    )}

                    {/* 소속 부서 */}
                    <div className="form-field">
                        <label className="form-label">
                            소속 부서 *
                        </label>

                        <select
                            required
                            value={departmentId}
                            disabled={saving || !canSave}
                            onChange={(e) => setDepartmentId(e.target.value)}
                            className="form-input"
                        >
                            <option value="">부서를 선택해주세요</option>

                            {departments
                                .filter((department) => department.use_yn === "Y")
                                .map((department) => (
                                    <option
                                        key={department.department_id}
                                        value={department.department_id}
                                    >
                                        {department.department_name}
                                    </option>
                                ))}
                        </select>
                    </div>

                    {/* 이메일 */}
                    {showPersonalFields && (
                        <div className="form-field">
                            <label className="form-label">
                                이메일
                            </label>

                            <input
                                type="email"
                                maxLength={255}
                                value={
                                    isCreate || canReadPersonal || emailChanged
                                        ? email
                                        : ""
                                }
                                readOnly={saving || !canEditPersonal}
                                onChange={(e) => {
                                    setEmail(e.target.value);
                                    setEmailChanged(true);
                                }}
                                className="form-input"
                            />
                        </div>
                    )}

                    {/* 연락처 */}
                    {showPersonalFields && (
                        <div className="form-field">
                            <label className="form-label">
                                연락처
                            </label>

                            <input
                                type="tel"
                                maxLength={20}
                                value={
                                    isCreate || canReadPersonal || mobilePhoneChanged
                                        ? mobilePhone
                                        : ""
                                }
                                readOnly={saving || !canEditPersonal}
                                onChange={(e) => {
                                    setMobilePhone(e.target.value);
                                    setMobilePhoneChanged(true);
                                }}
                                className="form-input"
                            />
                        </div>
                    )}

                    {/* 입사일 */}
                    <div className="form-field">
                        <label className="form-label">
                            입사일 *
                        </label>

                        <input
                            type="date"
                            required
                            value={hireDate}
                            readOnly={saving || !canSave}
                            onChange={(e) => setHireDate(e.target.value)}
                            className="form-input"
                        />
                    </div>

                    {/* 재직 상태 */}
                    <div className="form-field">
                        <label className="form-label">
                            재직 상태 *
                        </label>

                        <select
                            value={employmentStatus}
                            disabled={saving || !canSave}
                            onChange={(e) => setEmploymentStatus(e.target.value)}
                            className="form-input"
                        >
                            <option value="재직">재직</option>
                            <option value="휴직">휴직</option>
                            <option value="퇴사">퇴사</option>
                        </select>
                    </div>

                    {/* 하단 버튼 */}
                    <div className="form-actions">
                        <button
                            type="button"
                            onClick={onClose}
                            className="btn-secondary"
                            disabled={saving}
                        >
                            취소
                        </button>

                        {canSave && (
                            <button
                                type="submit"
                                disabled={saving}
                                className="btn-primary"
                            >
                                {saving
                                    ? "저장 중..."
                                    : employee
                                        ? "수정"
                                        : "등록"}
                            </button>
                        )}
                    </div>

                </form>
            </div>
        </div>
    );
}
