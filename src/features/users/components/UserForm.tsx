"use client";

import { useEffect, useState } from "react";
import type { User } from "../types";
import type { Employee } from "@/features/employees/types";
import { getEmployeesApi } from "@/features/employees/api";
import {
    sanitizeLoginId,
    validateLoginId,
    validatePassword,
    LOGIN_ID_MIN_LENGTH,
    LOGIN_ID_MAX_LENGTH,
    PASSWORD_MIN_LENGTH,
    PASSWORD_MAX_LENGTH,
    LOGIN_ID_VALIDATION_MESSAGE,
    PASSWORD_VALIDATION_MESSAGE,
} from "@/features/auth/validation";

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
        isActive: boolean
    ) => void | Promise<void>;
}

/**
 * 사용자 등록 및 수정 팝업
 *
 * - 기존 사원 선택
 * - 사용자 등록 시 로그인 ID 및 비밀번호 입력
 * - 로그인 ID 및 비밀번호 공통 유효성 검사
 * - 등록된 로그인 ID 변경 불가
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
    const [loginId, setLoginId] = useState("");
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
     * 사용자 수정 시에는 사원 목록을 조회하지 않습니다.
     */
    useEffect(() => {
        if (user) {
            setLoading(false);
            return;
        }

        async function loadEmployees() {
            try {
                const data = await getEmployeesApi();

                const availableEmployees = data.filter(
                    (employee) =>
                        !users.some(
                            (item) =>
                                item.employee_id === employee.employee_id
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
     * 로그인 ID 입력값 처리
     *
     * - 영문 대문자를 소문자로 변환
     * - 영문 소문자 및 숫자 이외의 문자 제거
     * - 최대 입력 길이 제한
     */
    function handleLoginIdChange(value: string) {
        setLoginId(sanitizeLoginId(value));
    }

    /**
     * 사용자 등록 및 수정 실행
     */
    async function handleSubmit(
        e: React.FormEvent<HTMLFormElement>
    ) {
        e.preventDefault();

        if (saving) return;

        /**
         * 사용자 등록 시에만 입력값 유효성 검사
         */
        if (!user) {
            if (!employeeId) {
                alert("소속 사원을 선택해주세요.");
                return;
            }

            if (!validateLoginId(loginId)) {
                alert(LOGIN_ID_VALIDATION_MESSAGE);
                return;
            }

            if (!validatePassword(password)) {
                alert(PASSWORD_VALIDATION_MESSAGE);
                return;
            }
        }

        try {
            setSaving(true);

            if (user) {
                // 계정 활성화 여부만 수정
                await onUpdate(isActive);
            } else {
                await onCreate(
                    Number(employeeId),
                    loginId,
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
                            로그인 ID{!user && " *"}
                        </label>

                        {user ? (
                            <>
                                {/* 수정 시 로그인 ID 변경 불가 */}
                                <input
                                    type="text"
                                    value={user.login_id}
                                    readOnly
                                    className="form-input bg-slate-100"
                                />

                                <p className="mt-1 text-xs text-slate-500">
                                    등록된 로그인 ID는 변경할 수 없습니다.
                                </p>
                            </>
                        ) : (
                            <>
                                {/* 등록 시 로그인 ID 입력 */}
                                <input
                                    type="text"
                                    required
                                    minLength={LOGIN_ID_MIN_LENGTH}
                                    maxLength={LOGIN_ID_MAX_LENGTH}
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    value={loginId}
                                    onChange={(e) =>
                                        handleLoginIdChange(e.target.value)
                                    }
                                    className="form-input"
                                />

                                <p className="mt-1 text-xs text-slate-500">
                                    {LOGIN_ID_VALIDATION_MESSAGE}
                                </p>
                            </>
                        )}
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
                                minLength={PASSWORD_MIN_LENGTH}
                                maxLength={PASSWORD_MAX_LENGTH}
                                value={password}
                                onChange={(e) =>
                                    setPassword(e.target.value)
                                }
                                className="form-input"
                            />

                            <p className="mt-1 text-xs text-slate-500">
                                {PASSWORD_VALIDATION_MESSAGE}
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