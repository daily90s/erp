"use client";

import { useEffect, useState } from "react";
import type { User } from "../types";
import type { Employee } from "@/features/employees/types";
import { getEmployeesApi } from "@/features/employees/api";

/**
 * 사용자 등록 및 수정 팝업 Props
 */
interface UserFormProps {
    user: User | null;
    users: User[];
    onClose: () => void;
    onCreate: (
        employeeId: number,
        loginId: string,
        password: string
    ) => void | Promise<void>;
    onUpdate: (
        loginId: string,
        isActive: boolean
    ) => void | Promise<void>;
}

/**
 * 사용자 등록 및 수정 팝업
 *
 * - 기존 사원 선택
 * - 로그인 ID 및 비밀번호 입력
 * - 계정 활성화 여부 관리
 */
export default function UserForm({
                                     user,
                                     users,
                                     onClose,
                                     onCreate,
                                     onUpdate,
                                 }: UserFormProps) {

    // 사용자 입력 상태
    const [employeeId, setEmployeeId] = useState(
        user ? String(user.employee_id) : ""
    );
    const [loginId, setLoginId] = useState(user?.login_id ?? "");
    const [password, setPassword] = useState("");
    const [isActive, setIsActive] = useState(
        user?.is_active ?? true
    );

    // 사원 목록 상태
    const [employees, setEmployees] = useState<Employee[]>([]);

    // 조회 및 저장 상태
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    /**
     * 등록 가능한 사원 목록 조회
     *
     * 이미 사용자 계정이 연결된 사원은 제외합니다.
     */
    useEffect(() => {
        async function loadEmployees() {
            try {
                const data = await getEmployeesApi();

                const availableEmployees = data.filter(
                    (employee) =>
                        !users.some(
                            (item) =>
                                item.employee_id === employee.employee_id &&
                                item.user_id !== user?.user_id
                        )
                );

                setEmployees(availableEmployees);

            } catch (error) {
                console.error("사원 목록 조회 오류:", error);

                alert(
                    error instanceof Error
                        ? error.message
                        : "사원 목록 조회 중 오류가 발생했습니다."
                );

            } finally {
                setLoading(false);
            }
        }

        void loadEmployees();
    }, [users, user]);

    /**
     * 사용자 등록 및 수정 실행
     */
    async function handleSubmit(
        e: React.FormEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        if (saving) return;

        if (!loginId.trim()) {
            alert("로그인 ID를 입력해주세요.");
            return;
        }

        if (!user && !employeeId) {
            alert("소속 사원을 선택해주세요.");
            return;
        }

        if (!user && password.length < 8) {
            alert("비밀번호는 8자 이상 입력해주세요.");
            return;
        }

        try {
            setSaving(true);

            if (user) {
                await onUpdate(
                    loginId.trim(),
                    isActive
                );
            } else {
                await onCreate(
                    Number(employeeId),
                    loginId.trim(),
                    password
                );
            }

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
                        {user ? "사용자 수정" : "사용자 등록"}
                    </h2>

                    <button
                        type="button"
                        onClick={onClose}
                        className="modal-close"
                    >
                        ×
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="form-stack">

                    {/* 사원 선택 */}
                    <div className="form-field">
                        <label className="form-label">
                            소속 사원 *
                        </label>

                        <select
                            required
                            value={employeeId}
                            disabled={!!user || loading}
                            onChange={(e) =>
                                setEmployeeId(e.target.value)
                            }
                            className="form-input disabled:bg-slate-100"
                        >
                            <option value="">
                                {loading
                                    ? "사원 목록 조회 중..."
                                    : "사원을 선택해주세요"}
                            </option>

                            {employees.map((employee) => (
                                <option
                                    key={employee.employee_id}
                                    value={employee.employee_id}
                                >
                                    {employee.employee_number} - {employee.employee_name}
                                </option>
                            ))}

                            {user && (
                                <option value={user.employee_id}>
                                    {user.employees.employee_number} - {user.employees.employee_name}
                                </option>
                            )}
                        </select>
                    </div>

                    {/* 로그인 ID */}
                    <div className="form-field">
                        <label className="form-label">
                            로그인 ID *
                        </label>

                        <input
                            type="text"
                            required
                            maxLength={50}
                            value={loginId}
                            onChange={(e) =>
                                setLoginId(e.target.value)
                            }
                            className="form-input"
                        />
                    </div>

                    {/* 비밀번호: 등록 시에만 표시 */}
                    {!user && (
                        <div className="form-field">
                            <label className="form-label">
                                초기 비밀번호 *
                            </label>

                            <input
                                type="password"
                                required
                                minLength={8}
                                value={password}
                                onChange={(e) =>
                                    setPassword(e.target.value)
                                }
                                className="form-input"
                            />

                            <p className="mt-1 text-xs text-slate-500">
                                비밀번호는 8자 이상 입력해주세요.
                            </p>
                        </div>
                    )}

                    {/* 계정 활성화 여부: 수정 시에만 표시 */}
                    {user && (
                        <div className="form-field">
                            <label className="form-label">
                                계정 상태
                            </label>

                            <label className="flex items-center gap-2">
                                <input
                                    type="checkbox"
                                    checked={isActive}
                                    onChange={(e) =>
                                        setIsActive(e.target.checked)
                                    }
                                    className="h-4 w-4"
                                />

                                <span className="text-sm text-slate-700">
                                    계정 활성화
                                </span>
                            </label>
                        </div>
                    )}

                    {/* 하단 버튼 */}
                    <div className="form-actions">

                        <button
                            type="button"
                            onClick={onClose}
                            className="btn-secondary"
                        >
                            취소
                        </button>

                        <button
                            type="submit"
                            disabled={saving || loading}
                            className="btn-primary disabled:opacity-50"
                        >
                            {saving
                                ? "처리 중..."
                                : user
                                    ? "수정"
                                    : "등록"}
                        </button>

                    </div>

                </form>
            </div>
        </div>
    );
}