"use client";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import { useEffect, useRef, useState } from "react";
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
    function showAlert(message: string, title: string = "알림") {
        setAlertState({
            open: true,
            title,
            message,
        });
    }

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
    function getErrorMessage(
        error: unknown,
        fallbackMessage: string
    ): string {
        return error instanceof Error
            ? error.message
            : fallbackMessage;
    }

    // 신규 등록할 부서 정보
    const [newDepartment, setNewDepartment] = useState<Department>({
        department_id: 0,
        department_code: "",
        department_name: "",
        use_yn: "Y",
    });

    // 현재 페이지 번호
    const [currentPage, setCurrentPage] = useState(1);
    const originalDepartmentRef = useRef<Department | null>(null);
    const [mutating, setMutating] = useState(false);
    const mutatingRef = useRef(false);
    const original = originalDepartmentRef.current;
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
    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(Math.max(1, totalPages));
        }
    }, [currentPage, totalPages]);

    // 현재 페이지에 표시할 부서 목록
    const paginatedDepartments = departments.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    /**
     * 상세 기능 권한 변경 시
     * 접근 권한이 없는 팝업 닫기
     */
    useEffect(() => {
        if (!canCreate) {
            setIsRegisterOpen(false);
        }

        if (!canEdit) {
            setEditingDepartment(null);
        }
    }, [canCreate, canEdit]);

    // ADMIN 권한 변경 시 이전 설정값을 가진 수정 팝업을 닫습니다.
    useEffect(() => { setEditingDepartment(null); }, [isAdmin]);

    /**
     * 부서 목록 조회 및 화면 상태 갱신
     *
     * @param keyword - 부서 검색 조건
     * @returns Promise<void>
     */
    async function fetchDepartments(
        keyword: string = ""
    ): Promise<void> {

        // 조회 권한이 없는 경우 API 호출 차단
        if (!canRead) {
            setDepartments([]);
            setLoading(false);
            return;
        }

        try {
            setLoading(true);

            // 부서 목록 조회 API 호출
            const data = await getDepartmentsApi(keyword);

            // 조회 결과를 화면 상태에 저장
            setDepartments(data);

        } catch (error) {
            console.error("부서 조회 오류:", error);

            showAlert(
                getErrorMessage(error, "부서 조회 중 오류가 발생했습니다."),
                "조회 오류"
            );

        } finally {
            setLoading(false);
        }
    }

    /**
     * 최초 화면 진입 및 조회 권한 변경 시
     * 부서 목록 조회
     */
    useEffect(() => {
        if (!canRead) {
            setDepartments([]);
            setLoading(false);
            return;
        }

        void fetchDepartments();
    }, [canRead, isAdmin]);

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
            <div className="page-header">
                <h1 className="page-title">
                    부서 관리
                </h1>

                {canCreate && (
                    <button
                        type="button"
                        onClick={() => setIsRegisterOpen(true)}
                        className="btn-primary"
                    >
                        + 부서 등록
                    </button>
                )}
            </div>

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
                    originalDepartmentRef.current = { ...department };
                    setEditingDepartment({ ...department });
                }}
            />

            {/* 전체 건수 및 페이지 이동 */}
            {canRead && (
                <div className="pagination">

                    {/* 전체 부서 건수 */}
                    <div className="pagination-info">
                        전체 {departments.length}건
                    </div>

                    {/* 페이지 이동 */}
                    <div className="pagination-controls">

                        {/* 이전 페이지 */}
                        <button
                            type="button"
                            onClick={() => setCurrentPage(currentPage - 1)}
                            disabled={currentPage === 1}
                            className="pagination-button"
                        >
                            이전
                        </button>

                        {/* 페이지 번호 */}
                        {Array.from(
                            { length: totalPages },
                            (_, index) => index + 1
                        ).map((page) => (
                            <button
                                key={page}
                                type="button"
                                onClick={() => setCurrentPage(page)}
                                className={`pagination-button ${
                                    currentPage === page
                                        ? "pagination-button-active"
                                        : ""
                                }`}
                            >
                                {page}
                            </button>
                        ))}

                        {/* 다음 페이지 */}
                        <button
                            type="button"
                            onClick={() => setCurrentPage(currentPage + 1)}
                            disabled={currentPage >= totalPages}
                            className="pagination-button"
                        >
                            다음
                        </button>

                    </div>
                </div>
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
                    onClose={() => { if (!mutatingRef.current) { originalDepartmentRef.current = null; setEditingDepartment(null); } }}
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
