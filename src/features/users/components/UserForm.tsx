"use client";

import Button from "@/components/common/Button";
import Checkbox from "@/components/common/Checkbox";
import FormField from "@/components/common/FormField";
import Input from "@/components/common/Input";
import Modal from "@/components/common/Modal";
import Select from "@/components/common/Select";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import { useEffect, useId, useState } from "react";
import type { User } from "../types";
import type { EmployeeReference } from "@/features/employees/types";
import { getUnregisteredEmployeeReferencesApi } from "@/features/employees/api";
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
} from "@/lib/validation";

/**
 * 사용자 등록 및 수정 팝업 Props
 */
interface UserFormProps {
    user: User | null;
    canCreate: boolean;
    canUpdate: boolean;
    currentUserId: number | null;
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
 * - 사용자 등록 시 로그인 아이디 및 비밀번호 입력
 * - 로그인 아이디 및 비밀번호 공통 유효성 검사
 * - 등록된 로그인 아이디 변경 불가
 * - 계정 활성화 여부 관리
 * - 상세 기능 권한에 따른 등록 및 수정 제어
 * - 자신의 계정 비활성화 방지
 */
export default function UserForm({
                                     user,
                                     canCreate,
                                     canUpdate,
                                     currentUserId,
                                     onClose,
                                     onCreate,
                                     onUpdate,
                                 }: UserFormProps) {

    const formId = useId();
    const isWorkspaceActive = useWorkspaceTabActive();

    // 사용자 등록 모드 여부
    const isCreate = !user;

    // 현재 작업에 대한 저장 권한
    const canSave = isCreate ? canCreate : canUpdate;

    // 자신의 계정 수정 여부

    const isSelf =
        user !== null &&
        user.user_id === currentUserId;

    // 계정 활성화 상태 변경 가능 여부
    const canChangeActive =
        !isCreate &&
        canUpdate &&
        currentUserId !== null &&
        !isSelf;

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
    const [employees, setEmployees] = useState<EmployeeReference[]>([]);

    // 조회 및 저장 상태
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    useWorkspaceTabStatus({ isDirty: isCreate ? canCreate && (employeeId !== "" || loginId !== "" || password !== "") : canChangeActive && isActive !== user?.is_active, isSaving: saving });


    /**
     * 등록 가능한 사원 목록 조회
     *
     * - 사용자 등록 권한이 있는 경우에만 조회
     * - 서버에서 사용자 계정 미등록 사원만 반환
     * - 사용자 수정 시에는 사원 목록을 조회하지 않음
     * - 팝업 종료 및 권한 변경 시 이전 응답 반영 방지
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const employeeLookupInputs = [user, canCreate] as const;
    const [previousEmployeeLookup, setPreviousEmployeeLookup] =
        useState<typeof employeeLookupInputs | null>(null);
    if (
        previousEmployeeLookup === null ||
        previousEmployeeLookup[0] !== user ||
        previousEmployeeLookup[1] !== canCreate
    ) {
        setPreviousEmployeeLookup(employeeLookupInputs);
        setEmployees([]);
        setLoading(!user && canCreate);
    }

    useEffect(() => {

        // 사용자 수정 모드 또는 등록 권한이 없는 경우
        if (user || !canCreate) {
            return;
        }

        let cancelled = false;

        async function loadEmployees() {


            try {

                // 서버에서 필터링된 미등록 사원 목록 조회
                const data =
                    await getUnregisteredEmployeeReferencesApi();

                if (cancelled) {
                    return;
                }

                // 별도의 사용자 목록 비교 없이 조회 결과 사용
                setEmployees(data);

            } catch (error) {

                if (cancelled) {
                    return;
                }

                console.error("사원 목록 조회 오류:", error);

                alert(
                    error instanceof Error
                        ? error.message
                        : "사원 목록 조회 중 오류가 발생했습니다."
                );

            } finally {

                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        void loadEmployees();

        return () => {
            cancelled = true;
        };

    }, [user, canCreate]);

    /**
     * 계정 상태 변경 권한이 없는 경우
     * 기존 계정 상태로 복원
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const activePermissionInputs = [user, canChangeActive] as const;
    const [previousActivePermission, setPreviousActivePermission] =
        useState<typeof activePermissionInputs | null>(null);
    if (
        previousActivePermission === null ||
        previousActivePermission[0] !== user ||
        previousActivePermission[1] !== canChangeActive
    ) {
        setPreviousActivePermission(activePermissionInputs);
        if (user && !canChangeActive) {
            setIsActive(user.is_active);
        }
    }

    /**
     * 로그인 아이디 입력값 처리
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

        if (saving || loading) return;

        // 등록 또는 수정 권한 확인
        if (!canSave) {
            alert("해당 작업을 수행할 권한이 없습니다.");
            return;
        }

        // 자신의 계정 비활성화 방지
        if (isSelf && !isActive) {
            alert("자신의 계정은 비활성화할 수 없습니다.");
            return;
        }

        // 계정 상태 변경 권한 확인
        if (user && !canChangeActive) {
            return;
        }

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

        } catch {
            // API 오류 안내는 부모 페이지에서 처리합니다.
        } finally {
            setSaving(false);
        }
    }

    return (
        <Modal
            open
            title={user ? "사용자 수정" : "사용자 등록"}
            onClose={onClose}
            active={isWorkspaceActive}
            busy={saving}
            closeOnEscape={false}
        >

            <form onSubmit={handleSubmit} className="form-stack">

                {/* 사원 선택 */}
                <FormField id={`${formId}-field-1`} label="소속 사원" required>
                    <Select
                        id={`${formId}-field-1`}
                        required
                        value={employeeId}
                        disabled={
                            !!user ||
                            loading ||
                            saving ||
                            !canCreate
                        }
                        onChange={(e) =>
                            setEmployeeId(e.target.value)
                        }
                        className="disabled:bg-slate-100"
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
                    </Select>
                </FormField>

                {/* 로그인 아이디 */}
                <div className="form-field">
                    <label className="form-label" htmlFor={`${formId}-login-id`}>
                        로그인 아이디{!user && " *"}
                    </label>

                    {user ? (
                        <>
                            {/* 수정 시 로그인 아이디 변경 불가 */}
                            <Input
                            id={`${formId}-login-id`}
                                type="text"
                                value={user.login_id}
                                readOnly
                                className="bg-slate-100"
                            />

                            <p className="mt-1 text-xs text-slate-500">
                                등록된 로그인 아이디는 변경할 수 없습니다.
                            </p>
                        </>
                    ) : (
                        <>
                            {/* 등록 시 로그인 아이디 입력 */}
                            <Input
                            id={`${formId}-login-id`}
                                type="text"
                                required
                                minLength={LOGIN_ID_MIN_LENGTH}
                                maxLength={LOGIN_ID_MAX_LENGTH}
                                autoCapitalize="none"
                                spellCheck={false}
                                value={loginId}
                                readOnly={saving || !canCreate}
                                onChange={(e) =>
                                    handleLoginIdChange(e.target.value)
                                }
                            />

                            <p className="mt-1 text-xs text-slate-500">
                                {LOGIN_ID_VALIDATION_MESSAGE}
                            </p>
                        </>
                    )}
                </div>

                {/* 비밀번호: 등록 시에만 표시 */}
                {!user && (
                    <FormField id={`${formId}-field-2`} label="초기 비밀번호" required>
                        <Input
                            id={`${formId}-field-2`}
                            type="password"
                            required
                            minLength={PASSWORD_MIN_LENGTH}
                            maxLength={PASSWORD_MAX_LENGTH}
                            value={password}
                            readOnly={saving || !canCreate}
                            onChange={(e) =>
                                setPassword(e.target.value)
                            }
                        />

                        <p className="mt-1 text-xs text-slate-500">
                            {PASSWORD_VALIDATION_MESSAGE}
                        </p>
                    </FormField>
                )}

                {/* 계정 활성화 여부: 수정 시에만 표시 */}
                {user && (
                    <div className="form-field">
                        <label className="form-label">
                            계정 상태
                        </label>

                        <label className="flex items-center gap-2">
                            <Checkbox
                                checked={
                                    canChangeActive
                                        ? isActive
                                        : user.is_active
                                }
                                disabled={saving || !canChangeActive}
                                onChange={(e) =>
                                    setIsActive(e.target.checked)
                                }
                            />

                            <span className="text-sm text-slate-700">
                                계정 활성화
                            </span>
                        </label>
                    </div>
                )}

                {/* 하단 버튼 */}
                <div className="form-actions">

                    <Button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        variant="secondary"
                    >
                        취소
                    </Button>

                    {/* 저장 권한 및 수정 가능 여부 확인 */}
                    {canSave &&
                        (isCreate || canChangeActive) && (
                            <Button
                                type="submit"
                                disabled={saving || loading}
                                variant="primary" className="disabled:opacity-50"
                            >
                                {saving
                                    ? "처리 중..."
                                    : user
                                        ? "수정"
                                        : "등록"}
                            </Button>
                        )}

                </div>

            </form>
        </Modal>
    );
}
