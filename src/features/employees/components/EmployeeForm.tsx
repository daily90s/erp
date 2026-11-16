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
        hireDate: string,
        employmentStatus: string
    ) => void | Promise<void>;
}

/**
 * 사원 등록 팝업
 *
 * 사번, 사원명, 소속 부서, 이메일,
 * 연락처, 입사일, 재직 상태를 입력합니다.
 */
export default function EmployeeForm({
                                         employee,
                                         onClose,
                                         onSave,
                                     }: EmployeeFormProps) {

// 사원 입력 상태 (등록 / 수정 공용)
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
     * 등록 팝업이 열릴 때 부서 목록 조회
     */
    useEffect(() => {
        async function loadDepartments() {
            try {
                const data = await getDepartmentsApi();
                setDepartments(data);
                //console.log("부서 조회 결과:", data);
                //console.log("사용 가능한 부서:", data.filter((department: Department) => department.use_yn === "Y"));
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
     * 사원 등록 실행
     */
    async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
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
                hireDate,
                employmentStatus
            );
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-xl rounded-xl bg-white p-6 shadow-xl">

                {/* 팝업 제목 */}
                <div className="mb-6 flex items-center justify-between">
                    <h2 className="text-xl font-bold text-slate-800">
                        {employee ? "사원 수정" : "사원 등록"}
                    </h2>

                    <button
                        type="button"
                        onClick={onClose}
                        className="text-2xl text-slate-400 hover:text-slate-700"
                    >
                        ×
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">

                    {/* 사번 */}
                    <div>
                        <label className="mb-1 block text-sm font-medium">
                            사번 *
                        </label>
                        <input
                            type="text"
                            required
                            maxLength={20}
                            value={employeeNumber}
                            onChange={(e) => setEmployeeNumber(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                    </div>

                    {/* 사원명 */}
                    <div>
                        <label className="mb-1 block text-sm font-medium">
                            사원명 *
                        </label>
                        <input
                            type="text"
                            required
                            maxLength={100}
                            value={employeeName}
                            onChange={(e) => setEmployeeName(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                    </div>

                    {/* 소속 부서 */}
                    <div>
                        <label className="mb-1 block text-sm font-medium">
                            소속 부서 *
                        </label>

                        <select
                            required
                            value={departmentId}
                            onChange={(e) => setDepartmentId(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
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
                    <div>
                        <label className="mb-1 block text-sm font-medium">
                            이메일
                        </label>
                        <input
                            type="email"
                            maxLength={255}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                    </div>

                    {/* 연락처 */}
                    <div>
                        <label className="mb-1 block text-sm font-medium">
                            연락처
                        </label>
                        <input
                            type="tel"
                            maxLength={20}
                            value={mobilePhone}
                            onChange={(e) => setMobilePhone(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                    </div>

                    {/* 입사일 */}
                    <div>
                        <label className="mb-1 block text-sm font-medium">
                            입사일 *
                        </label>
                        <input
                            type="date"
                            required
                            value={hireDate}
                            onChange={(e) => setHireDate(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                    </div>

                    {/* 재직 상태 */}
                    <div>
                        <label className="mb-1 block text-sm font-medium">
                            재직 상태 *
                        </label>
                        <select
                            value={employmentStatus}
                            onChange={(e) => setEmploymentStatus(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                        >
                            <option value="재직">재직</option>
                            <option value="휴직">휴직</option>
                            <option value="퇴사">퇴사</option>
                        </select>
                    </div>

                    {/* 하단 버튼 */}
                    <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg border border-slate-300 px-5 py-2 text-sm"
                        >
                            취소
                        </button>

                        <button
                            type="submit"
                            disabled={saving}
                            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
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