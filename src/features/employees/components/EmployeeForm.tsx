"use client";

import { useEffect, useState } from "react";
import { getDepartmentsApi } from "@/features/departments/api";
import type { Department } from "@/features/departments/types";
import type { Employee } from "@/features/employees/types";

/**
 * 사원 등록 팝업 Props
 */
interface EmployeeFormProps {
    employee?: Employee | null;
    onClose: () => void;
    onSave: (
        employeeNumber: string,
        employeeName: string,
        departmentId: number,
        email: string | null,
        mobilePhone: string | null,
        birthDate: string | null,
        hireDate: string,
        employmentStatus: string
    ) => void | Promise<void>;
}

/**
 * 사원 등록 및 수정 팝업
 */
export default function EmployeeForm({
                                         employee,
                                         onClose,
                                         onSave,
                                     }: EmployeeFormProps) {

    // 사원 입력 상태
    const [employeeNumber, setEmployeeNumber] = useState(
        employee?.employee_number ?? ""
    );

    const [employeeName, setEmployeeName] = useState(
        employee?.employee_name ?? ""
    );

    const [departmentId, setDepartmentId] = useState(
        employee?.department_id?.toString() ?? ""
    );

    const [email, setEmail] = useState(
        employee?.email ?? ""
    );

    const [mobilePhone, setMobilePhone] = useState(
        employee?.mobile_phone ?? ""
    );

    const [birthDate, setBirthDate] = useState(
        employee?.birth_date?.slice(0, 10) ?? ""
    );

    const [hireDate, setHireDate] = useState(
        employee?.hire_date?.slice(0, 10) ?? ""
    );

    const [employmentStatus, setEmploymentStatus] = useState(
        employee?.employment_status ?? "재직"
    );

    // 중복 등록 방지
    const [saving, setSaving] = useState(false);

    // 부서 목록 상태
    const [departments, setDepartments] = useState<Department[]>([]);

    /**
     * 등록 팝업 진입 시 부서 목록 조회
     */
    useEffect(() => {
        async function loadDepartments() {
            try {
                const data = await getDepartmentsApi();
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
     * 사원 등록 및 수정 실행
     */
    async function handleSubmit(
        e: React.FormEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        if (saving) return;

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
                email.trim() || null,
                mobilePhone.trim() || null,
                birthDate || null,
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
                            onChange={(e) => setEmployeeName(e.target.value)}
                            className="form-input"
                        />
                    </div>

                    {/* 생년월일 */}
                    <div className="form-field">
                        <label className="form-label">
                            생년월일
                        </label>

                        <input
                            type="date"
                            value={birthDate}
                            onChange={(e) => setBirthDate(e.target.value)}
                            className="form-input"
                        />
                    </div>

                    {/* 소속 부서 */}
                    <div className="form-field">
                        <label className="form-label">
                            소속 부서 *
                        </label>

                        <select
                            required
                            value={departmentId}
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
                    <div className="form-field">
                        <label className="form-label">
                            이메일
                        </label>

                        <input
                            type="email"
                            maxLength={255}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="form-input"
                        />
                    </div>

                    {/* 연락처 */}
                    <div className="form-field">
                        <label className="form-label">
                            연락처
                        </label>

                        <input
                            type="tel"
                            maxLength={20}
                            value={mobilePhone}
                            onChange={(e) => setMobilePhone(e.target.value)}
                            className="form-input"
                        />
                    </div>

                    {/* 입사일 */}
                    <div className="form-field">
                        <label className="form-label">
                            입사일 *
                        </label>

                        <input
                            type="date"
                            required
                            value={hireDate}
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
                    </div>

                </form>
            </div>
        </div>
    );
}