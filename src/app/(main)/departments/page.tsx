"use client";

import Button from "@/components/common/Button";
import PageHeader from "@/components/common/PageHeader";
import Pagination from "@/components/common/Pagination";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import type { Department } from "@/features/departments/types";
import DepartmentTable from "@/features/departments/components/DepartmentTable";
import DepartmentForm from "@/features/departments/components/DepartmentForm";
import DepartmentSearch from "@/features/departments/components/DepartmentSearch";
import AlertDialog from "@/components/common/AlertDialog";
import {
    getDepartmentsApi,
    createDepartmentApi,
    updateDepartmentApi,
    deleteDepartmentApi,
} from "@/features/departments/api";

/** 오류 객체에 포함된 메시지 또는 기본 안내 문구를 반환한다. */
function getErrorMessage(
    error: unknown,
    fallbackMessage: string
): string {
    return error instanceof Error
        ? error.message
        : fallbackMessage;
}

/**
 * 부서 관리 화면
 *
 * 부서 목록 API를 호출하고 조회 결과를 테이블에 표시합니다.
 * 상세 기능 권한에 따라 조회, 등록, 수정, 삭제 기능을 제어합니다.
 */
export default function DepartmentsPage() {
    // 공통 인증 Context에서 상세 기능 권한 확인
    const { hasPermission, hasRole } = useAuth();
    const isAdmin = hasRole("ADMIN");

    const canRead = hasPermission("ORG_DEPARTMENT_READ");
    const canCreate = hasPermission("ORG_DEPARTMENT_CREATE");
    const canUpdate = hasPermission("ORG_DEPARTMENT_UPDATE");
    const canDelete = hasPermission("ORG_DEPARTMENT_DELETE");

    // 수정 또는 삭제를 위한 상세 팝업 접근 권한
    const canEdit = canRead && (canUpdate || canDelete);

    // 조회된 부서 목록을 저장하는 상태
    const [departments, setDepartments] = useState<Department[]>([]);

    // 부서 등록창 표시 여부
    const [isRegisterOpen, setIsRegisterOpen] = useState(false);

    // API 호출 중 여부
    const [loading, setLoading] = useState(true);

    // 수정 버튼을 클릭했을 때 선택한 부서 정보 저장
    const [editingDepartment, setEditingDepartment] =
        useState<Department | null>(null);

    // 부서 검색 조건
    const [searchKeyword, setSearchKeyword] = useState("");

    // 공통 알림 팝업 상태
    const [alertState, setAlertState] = useState({
        open: false,
        title: "알림",
        message: "",
    });

    /**
     * 공통 알림 팝업 표시
     *
     * @param message - 표시할 메시지
     * @param title - 팝업 제목
     */
    const showAlert = useCallback((message: string, title: string = "알림") => {
        setAlertState({
            open: true,
            title,
            message,
        });
    }, []);

    /**
     * 공통 알림 팝업 닫기
     */
    function closeAlert() {
        setAlertState((prev) => ({
            ...prev,
            open: false,
        }));
    }

    /**
     * 오류 메시지 추출
     *
     * @param error - 발생한 오류
     * @param fallbackMessage - 기본 오류 메시지
     */

    // 신규 등록할 부서 정보
    const [newDepartment, setNewDepartment] = useState<Department>({
        department_id: 0,
        department_code: "",
        department_name: "",
        use_yn: "Y",
    });

    // 현재 페이지 번호
    const [currentPage, setCurrentPage] = useState(1);
    const [original, setOriginalDepartment] = useState<Department | null>(null);
    const [mutating, setMutating] = useState(false);
    const mutatingRef = useRef(false);
    const isCreateDirty = canCreate && isRegisterOpen && (
        newDepartment.department_code !== "" || newDepartment.department_name !== "" || newDepartment.use_yn !== "Y"
    );
    const isEditDirty = canUpdate && editingDepartment !== null && original !== null && (
        editingDepartment.department_code !== original.department_code ||
        editingDepartment.department_name !== original.department_name ||
        editingDepartment.use_yn !== original.use_yn ||
        (isAdmin && editingDepartment.is_system_mgr !== original.is_system_mgr)
    );

    useWorkspaceTabStatus({ isDirty: isCreateDirty || isEditDirty, isSaving: mutating });


    // 페이지당 표시할 부서 수
    const pageSize = 10;

    // 전체 페이지 수
    const totalPages = Math.ceil(departments.length / pageSize);

    /**
     * 전체 페이지 수가 줄어들었을 때
     * 현재 페이지를 유효한 범위로 보정
     */
    if (currentPage > Math.max(1, totalPages)) {
        setCurrentPage(Math.max(1, totalPages));
    }

    // 현재 페이지에 표시할 부서 목록
    const paginatedDepartments = departments.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    /**
     * 상세 기능 권한 변경 시
     * 접근 권한이 없는 팝업 닫기
     */
    if (!canCreate && isRegisterOpen) {
        setIsRegisterOpen(false);
    }
    if (!canEdit && editingDepartment !== null) {
        setEditingDepartment(null);
        setOriginalDepartment(null);
    }

    // ADMIN 권한 변경 시 이전 설정값을 가진 수정 팝업을 닫습니다.
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const adminScopeInputs = [isAdmin] as const;
    const [previousAdminScope, setPreviousAdminScope] =
        useState<typeof adminScopeInputs | null>(null);
    if (
        previousAdminScope === null ||
        previousAdminScope[0] !== isAdmin
    ) {
        setPreviousAdminScope(adminScopeInputs);
        setEditingDepartment(null);
        setOriginalDepartment(null);
    }

    /**
     * 부서 목록 조회 및 화면 상태 갱신
     *
     * @param keyword - 부서 검색 조건
     * @returns Promise<void>
     */
    const requestIdRef = useRef(0);

    /** 초기 조회와 재조회에서 공통으로 사용하는 서버 요청 */
    const requestDepartments = useCallback(async (keyword: string = "") => {
        if (!canRead) return;
        const requestId = ++requestIdRef.current;
        // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
        await getDepartmentsApi(keyword)
            .then((data) => {
                if (requestId === requestIdRef.current) {
                    setDepartments(data);
                }
            })
            .catch((error: unknown) => {
                if (requestId !== requestIdRef.current) return;
                console.error("부서 조회 오류:", error);
                showAlert(
                    getErrorMessage(error, "부서 조회 중 오류가 발생했습니다."),
                    "조회 오류"
                );
            })
            .finally(() => {
                if (requestId === requestIdRef.current) {
                    setLoading(false);
                }
            });
    }, [canRead, showAlert]);

    async function fetchDepartments(keyword: string = "") {
        if (!canRead) return;
        setLoading(true);
        await requestDepartments(keyword);
    }

    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const departmentLookupInputs = [canRead, isAdmin] as const;
    const [previousDepartmentLookup, setPreviousDepartmentLookup] =
        useState<typeof departmentLookupInputs | null>(null);
    if (
        previousDepartmentLookup === null ||
        previousDepartmentLookup[0] !== canRead ||
        previousDepartmentLookup[1] !== isAdmin
    ) {
        setPreviousDepartmentLookup(departmentLookupInputs);
        setDepartments([]);
        setLoading(canRead);
    }

    const invalidateDepartments = useCallback(() => {
        requestIdRef.current++;
    }, []);

    useEffect(() => {
        if (canRead) void requestDepartments();
        return invalidateDepartments;
    }, [canRead, isAdmin, requestDepartments, invalidateDepartments]);

    /**
     * 부서 등록 처리
     *
     * 입력값을 검증하고 등록 API를 호출합니다.
     * 등록 성공 시 입력값을 초기화하고 목록을 다시 조회합니다.
     *
     * @returns Promise<void>
     */
    async function handleRegisterDepartment(): Promise<void> {
        if (mutatingRef.current) return;

        if (!canCreate) {
            showAlert("해당 작업을 수행할 권한이 없습니다.", "권한 오류");
            return;
        }

        const code = newDepartment.department_code.trim();
        const name = newDepartment.department_name.trim();

        // 필수 입력값 검증
        if (!code || !name) {
            showAlert("부서 코드와 부서명을 입력해주세요.");
            return;
        }

        mutatingRef.current = true;
        setMutating(true);
        try {

            // 부서 등록 API 호출
            await createDepartmentApi(code, name, newDepartment.use_yn);

            // 등록 입력값 초기화
            setNewDepartment({
                department_id: 0,
                department_code: "",
                department_name: "",
                use_yn: "Y",
            });

            // 등록 팝업 닫기
            setIsRegisterOpen(false);

            showAlert("부서가 등록되었습니다.");

            // 부서 목록 다시 조회
            await fetchDepartments(searchKeyword);

        } catch (error) {
            console.error("부서 등록 오류:", error);

            showAlert(
                getErrorMessage(error, "부서 등록 중 오류가 발생했습니다."),
                "등록 오류"
            );
        } finally {
            mutatingRef.current = false;
            setMutating(false);
        }
    }

    /**
     * 부서 수정 저장 처리
     *
     * 수정된 부서 정보를 API로 전달하고,
     * 성공하면 팝업을 닫은 후 목록을 다시 조회합니다.
     *
     * @returns Promise<void>
     */
    async function handleUpdateDepartment(): Promise<void> {
        if (mutatingRef.current) return;

        if (!canUpdate) {
            showAlert("해당 작업을 수행할 권한이 없습니다.", "권한 오류");
            return;
        }

        if (!editingDepartment) return;

        const departmentCode = editingDepartment.department_code.trim();
        const departmentName = editingDepartment.department_name.trim();

        // 필수 입력값 검증
        if (!departmentCode || !departmentName) {
            showAlert("부서 코드와 부서명을 입력해주세요.");
            return;
        }

        mutatingRef.current = true;
        setMutating(true);
        try {

            // 수정 API 호출
            await updateDepartmentApi(
                editingDepartment.department_id,
                departmentCode,
                departmentName,
                editingDepartment.use_yn,
                isAdmin ? editingDepartment.is_system_mgr : undefined
            );

            // 수정 팝업 닫기
            setEditingDepartment(null);

            showAlert("부서 정보가 수정되었습니다.");

            // 부서 목록 새로고침
            await fetchDepartments(searchKeyword);

        } catch (error) {
            console.error("부서 수정 오류:", error);

            showAlert(
                getErrorMessage(error, "부서 수정 중 오류가 발생했습니다."),
                "수정 오류"
            );
        } finally {
            mutatingRef.current = false;
            setMutating(false);
        }
    }

    /**
     * 부서 삭제 처리
     *
     * 선택한 부서의 삭제 여부를 확인한 후
     * 삭제 API를 호출합니다.
     * 삭제 성공 시 팝업을 닫고 목록을 다시 조회합니다.
     *
     * @returns Promise<void>
     */
    async function handleDeleteDepartment(): Promise<void> {
        if (mutatingRef.current) return;

        if (!canDelete) {
            showAlert("해당 작업을 수행할 권한이 없습니다.", "권한 오류");
            return;
        }

        if (!editingDepartment) return;

        // 삭제 여부 확인
        const confirmed = window.confirm(
            `${editingDepartment.department_name} 부서를 삭제하시겠습니까?`
        );

        if (!confirmed) return;

        mutatingRef.current = true;
        setMutating(true);
        try {

            // 삭제 API 호출
            await deleteDepartmentApi(editingDepartment.department_id);

            // 수정 팝업 닫기
            setEditingDepartment(null);

            showAlert("부서가 삭제되었습니다.");

            // 부서 목록 다시 조회
            await fetchDepartments(searchKeyword);

        } catch (error) {
            console.error("부서 삭제 오류:", error);

            showAlert(
                getErrorMessage(error, "부서 삭제 중 오류가 발생했습니다."),
                "삭제 오류"
            );
        } finally {
            mutatingRef.current = false;
            setMutating(false);
        }
    }

    return (
        <div className="management-page w-full">

            {/* 화면 제목 및 등록 버튼 */}
            <PageHeader
                title="부서 관리"
                actions={canCreate && (
                    <Button
                        type="button"
                        onClick={() => setIsRegisterOpen(true)}
                        variant="primary"
                    >
                        + 부서 등록
                    </Button>
                )}
            />

            {/* 부서 조건 조회 */}
            {canRead && (
                <DepartmentSearch
                    onSearch={(keyword) => {
                        setSearchKeyword(keyword);
                        setCurrentPage(1);
                        void fetchDepartments(keyword);
                    }}
                />
            )}

            {/* 부서 목록 테이블 */}
            <DepartmentTable
                isAdmin={isAdmin}
                departments={canRead ? paginatedDepartments : []}
                loading={canRead && loading}
                canEdit={canEdit}
                onEdit={(department) => {
                    if (!canEdit) return;
                    setOriginalDepartment({ ...department });
                    setEditingDepartment({ ...department });
                }}
            />

            {/* 전체 건수 및 페이지 이동 */}
            {canRead && (
                <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalCount={departments.length}
                    onPageChange={setCurrentPage}
                />
            )}

            {/* 부서 등록 팝업 */}
            {canCreate && isRegisterOpen && (
                <DepartmentForm
                    saving={mutating}
                    mode="create"
                    department={newDepartment}
                    canUpdate={canUpdate}
                    canDelete={false}
                    onChange={setNewDepartment}
                    onClose={() => {
                        if (mutatingRef.current) return;

                        // 등록 취소 시 입력값 초기화
                        setNewDepartment({
                            department_id: 0,
                            department_code: "",
                            department_name: "",
                            use_yn: "Y",
                        });

                        setIsRegisterOpen(false);
                    }}
                    onSave={handleRegisterDepartment}
                />
            )}

            {/* 부서 수정 팝업 */}
            {canEdit && editingDepartment && (
                <DepartmentForm
                    saving={mutating}
                    mode="edit"
                    isAdmin={isAdmin}
                    department={editingDepartment}
                    canUpdate={canUpdate}
                    canDelete={canDelete}
                    onChange={setEditingDepartment}
                    onClose={() => { if (!mutatingRef.current) { setOriginalDepartment(null); setEditingDepartment(null); } }}
                    onSave={handleUpdateDepartment}
                    onDelete={handleDeleteDepartment}
                />
            )}

            {/* 공통 알림 팝업 */}
            <AlertDialog
                open={alertState.open}
                title={alertState.title}
                message={alertState.message}
                onClose={closeAlert}
            />

        </div>
    );
}
