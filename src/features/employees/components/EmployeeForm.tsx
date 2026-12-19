"use client";

import {
    EMPLOYMENT_STATUS,
} from "@/features/common-codes/constants";

import {
    useCommonCodes,
} from "@/features/common-codes/CommonCodeProvider";

import Button from "@/components/common/Button";
import FormField from "@/components/common/FormField";
import Input from "@/components/common/Input";
import Modal from "@/components/common/Modal";
import Select from "@/components/common/Select";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import { useEffect, useId, useState } from "react";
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

    // 공통코드의 재직 상태 목록 및 표시 명칭 조회
    const { groups, label } = useCommonCodes();

    const employmentOptions = groups.find(
        group => group.group_code === "EMPLOYMENT_STATUS"
    );
    const formId = useId();
    const isWorkspaceActive = useWorkspaceTabActive();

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
        employee?.employment_status ?? EMPLOYMENT_STATUS.EMPLOYED
    );

    // 중복 저장 방지
    const [saving, setSaving] = useState(false);

    const isBasicDirty = canSave && (
        employeeNumber !== (employee?.employee_number ?? "") ||
        employeeName !== (employee?.employee_name ?? "") ||
        departmentId !== (employee?.department_id?.toString() ?? "") ||
        hireDate !== (employee?.hire_date?.slice(0, 10) ?? "") ||
        employmentStatus !== (employee?.employment_status ?? EMPLOYMENT_STATUS.EMPLOYED)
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
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const personalFieldsInputs = [isCreate, canReadPersonal, employee, canUpdatePersonal] as const;
    const [previousPersonalFields, setPreviousPersonalFields] =
        useState<typeof personalFieldsInputs | null>(null);
    if (
        previousPersonalFields === null ||
        previousPersonalFields[0] !== isCreate ||
        previousPersonalFields[1] !== canReadPersonal ||
        previousPersonalFields[2] !== employee ||
        previousPersonalFields[3] !== canUpdatePersonal
    ) {
        const resetPersonalFields = previousPersonalFields === null ||
            previousPersonalFields[0] !== isCreate ||
            previousPersonalFields[1] !== canReadPersonal ||
            previousPersonalFields[2] !== employee ||
            !canUpdatePersonal;
        setPreviousPersonalFields(personalFieldsInputs);
        if (resetPersonalFields && !isCreate) {
            setEmail(canReadPersonal ? employee?.email ?? "" : "");
            setMobilePhone(canReadPersonal ? employee?.mobile_phone ?? "" : "");
            setBirthDate(canReadPersonal ? employee?.birth_date?.slice(0, 10) ?? "" : "");
            setEmailChanged(false);
            setMobilePhoneChanged(false);
            setBirthDateChanged(false);
        }
    }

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
        <Modal
            open
            title={employee ? "사원 수정" : "사원 등록"}
            onClose={onClose}
            active={isWorkspaceActive}
            busy={saving}
            closeOnEscape={false}
        >

            <form
                onSubmit={handleSubmit}
                className="form-stack"
            >

                {/* 사번 */}
                <FormField id={`${formId}-field-1`} label="사번" required>
                    <Input
                        id={`${formId}-field-1`}
                        type="text"
                        required
                        maxLength={20}
                        value={employeeNumber}
                        readOnly={saving || !canSave}
                        onChange={(e) => setEmployeeNumber(e.target.value)}
                    />
                </FormField>

                {/* 사원명 */}
                <FormField id={`${formId}-field-2`} label="사원명" required>
                    <Input
                        id={`${formId}-field-2`}
                        type="text"
                        required
                        maxLength={100}
                        value={employeeName}
                        readOnly={saving || !canSave}
                        onChange={(e) => setEmployeeName(e.target.value)}
                    />
                </FormField>

                {/* 생년월일 */}
                {showPersonalFields && (
                    <FormField id={`${formId}-field-3`} label="생년월일">
                        <Input
                            id={`${formId}-field-3`}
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
                        />
                    </FormField>
                )}

                {/* 소속 부서 */}
                <FormField id={`${formId}-field-4`} label="소속 부서" required>
                    <Select
                        id={`${formId}-field-4`}
                        required
                        value={departmentId}
                        disabled={saving || !canSave}
                        onChange={(e) => setDepartmentId(e.target.value)}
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
                    </Select>
                </FormField>

                {/* 이메일 */}
                {showPersonalFields && (
                    <FormField id={`${formId}-field-5`} label="이메일">
                        <Input
                            id={`${formId}-field-5`}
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
                        />
                    </FormField>
                )}

                {/* 연락처 */}
                {showPersonalFields && (
                    <FormField id={`${formId}-field-6`} label="연락처">
                        <Input
                            id={`${formId}-field-6`}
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
                        />
                    </FormField>
                )}

                {/* 입사일 */}
                <FormField id={`${formId}-field-7`} label="입사일" required>
                    <Input
                        id={`${formId}-field-7`}
                        type="date"
                        required
                        value={hireDate}
                        readOnly={saving || !canSave}
                        onChange={(e) => setHireDate(e.target.value)}
                    />
                </FormField>

                {/* 재직 상태 */}
                <FormField id={`${formId}-field-8`} label="재직 상태" required>
                    <Select
                        id={`${formId}-field-8`}
                        value={employmentStatus}
                        disabled={saving || !canSave}
                        onChange={(e) => setEmploymentStatus(e.target.value)}
                    >
                        {/* 활성 코드 목록을 우선 표시하고 미조회 시 기본 코드 사용 */}
                        {(
                            employmentOptions?.use_yn === "Y"
                                ? employmentOptions.codes
                                    .filter(code => code.use_yn === "Y")
                                    .map(code => code.code)
                                : Object.values(EMPLOYMENT_STATUS)
                        ).map(code => (
                            <option
                                key={code}
                                value={code}
                            >
                                {label("EMPLOYMENT_STATUS", code)}
                            </option>
                        ))}
                    </Select>
                </FormField>

                {/* 하단 버튼 */}
                <div className="form-actions">
                    <Button
                        type="button"
                        onClick={onClose}
                        variant="secondary"
                        disabled={saving}
                    >
                        취소
                    </Button>

                    {canSave && (
                        <Button
                            type="submit"
                            disabled={saving}
                            variant="primary"
                        >
                            {saving
                                ? "저장 중..."
                                : employee
                                    ? "수정"
                                    : "등록"}
                        </Button>
                    )}
                </div>

            </form>
        </Modal>
    );
}
