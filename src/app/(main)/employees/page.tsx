"use client";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import EmployeeSearch from "@/features/employees/components/EmployeeSearch";
import EmployeeTable from "@/features/employees/components/EmployeeTable";
import type { Employee } from "@/features/employees/types";
import EmployeeForm from "@/features/employees/components/EmployeeForm";
import {
    getEmployeesApi,
    createEmployeeApi,
    updateEmployeeApi,
    deleteEmployeeApi,
} from "@/features/employees/api";

/**
 * 사원 관리 페이지
 *
 * 사원 목록 조회, 검색 및 페이징 기능을 제공합니다.
 * 상세 기능 권한에 따라 사원 관리 기능과
 * 개인정보 조회 및 수정 기능을 제어합니다.
 */
export default function EmployeesPage() {

    // 공통 인증 Context에서 상세 기능 권한 확인
    const { hasPermission } = useAuth();

// 사원 조회 권한
    const canReadBasic = hasPermission("HR_EMPLOYEE_READ_BASIC");
    const canReadPersonal = hasPermission("HR_EMPLOYEE_READ_ALL");

// 기본 조회 또는 전체 조회 권한 보유 여부
    const canRead = canReadBasic || canReadPersonal;

// 사원 등록 권한
    const canCreate = hasPermission("HR_EMPLOYEE_CREATE");

// 사원 수정 권한
    const canUpdateBasic = hasPermission("HR_EMPLOYEE_UPDATE_BASIC");
    const canUpdatePersonal = hasPermission("HR_EMPLOYEE_UPDATE_ALL");

// 기본 수정 또는 전체 수정 권한 보유 여부
    const canUpdate = canUpdateBasic || canUpdatePersonal;

// 사원 삭제 권한
    const canDelete = hasPermission("HR_EMPLOYEE_DELETE");

    // 사원 목록 상태
    const [employees, setEmployees] = useState<Employee[]>([]);

    // 목록 조회 진행 여부
    const [loading, setLoading] = useState(true);

    // 현재 페이지
    const [currentPage, setCurrentPage] = useState(1);

    // 현재 검색 조건
    const [searchKeyword, setSearchKeyword] = useState("");

    // 이전 조회 요청의 결과 반영 방지
    const requestIdRef = useRef(0);

    const [deleting, setDeleting] = useState(false);
    const deletingRef = useRef(false);
    useWorkspaceTabStatus({ isDirty: false, isSaving: deleting });


    // 현재 조회 권한 상태
    const readPermissionKey = `${canRead}:${canReadPersonal}`;

    // 목록 조회 당시 권한 상태
    const [loadedPermissionKey, setLoadedPermissionKey] =
        useState<string | null>(null);

    // 현재 권한과 조회 당시 권한이 일치하는 목록만 사용
    const visibleEmployees =
        canRead && loadedPermissionKey === readPermissionKey
            ? employees
            : [];

    // 페이지당 표시 건수
    const pageSize = 10;

    // 전체 페이지 수
    const totalPages = Math.ceil(
        visibleEmployees.length / pageSize
    );

    // 현재 페이지에 표시할 사원 목록
    const paginatedEmployees = visibleEmployees.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    // 사원 등록 팝업 표시 여부
    const [isFormOpen, setIsFormOpen] = useState(false);

    // 수정할 사원 정보
    const [editingEmployee, setEditingEmployee] =
        useState<Employee | null>(null);

    /**
     * 사원 목록 조건 조회
     *
     * @param keyword - 사번 또는 사원명 검색어
     */
    const loadEmployees = useCallback(
        async (keyword: string = "") => {

            // 새로운 조회 요청 번호 생성
            const requestId = ++requestIdRef.current;

            // 조회 권한이 없는 경우 API 호출 차단
            if (!canRead) {
                setEmployees([]);
                setLoadedPermissionKey(null);
                setLoading(false);
                return;
            }

            try {
                setLoading(true);

                // 사원 목록 API 호출
                const data = await getEmployeesApi(keyword);

                // 이전 요청의 응답은 반영하지 않음
                if (requestId !== requestIdRef.current) {
                    return;
                }

                // 조회 결과 저장
                setEmployees(data);

                // 조회 당시 권한 상태 저장
                setLoadedPermissionKey(readPermissionKey);

                // 검색 후 첫 페이지로 이동
                setCurrentPage(1);

            } catch (error) {

                // 이전 요청의 오류는 처리하지 않음
                if (requestId !== requestIdRef.current) {
                    return;
                }

                setEmployees([]);
                setLoadedPermissionKey(null);

                console.error("사원 목록 조회 오류:", error);

                alert(
                    error instanceof Error
                        ? error.message
                        : "사원 목록 조회 중 오류가 발생했습니다."
                );

            } finally {

                // 현재 조회 요청에 대해서만 로딩 상태 변경
                if (requestId === requestIdRef.current) {
                    setLoading(false);
                }
            }
        },
        [canRead, readPermissionKey]
    );

    /**
     * 페이지 최초 진입 및 조회 권한 변경 처리
     *
     * 개인정보 조회 권한이 변경되면
     * 기존 데이터를 제거하고 다시 조회합니다.
     */
    useEffect(() => {

        // 이전 조회 요청 무효화
        requestIdRef.current += 1;

        // 기존 사원 목록 초기화
        setEmployees([]);
        setLoadedPermissionKey(null);
        setCurrentPage(1);

        // 수정 중인 사원 정보 초기화
        setEditingEmployee(null);
        setIsFormOpen(false);

        if (!canRead) {
            setLoading(false);
            return;
        }

        void loadEmployees(searchKeyword);

        return () => {
            // 컴포넌트 종료 또는 권한 변경 시
            // 이전 조회 요청의 응답 반영 방지
            requestIdRef.current += 1;
        };

    }, [canRead, loadEmployees, searchKeyword]);

    /**
     * 등록 및 수정 권한 변경 시 팝업 접근 제어
     */
    useEffect(() => {

        if (!isFormOpen) {
            return;
        }

        // 수정 팝업 접근 권한 확인
        if (editingEmployee) {

            if (!canRead || !canUpdate) {
                setEditingEmployee(null);
                setIsFormOpen(false);
            }

            return;
        }

        // 등록 팝업 접근 권한 확인
        if (!canCreate) {
            setIsFormOpen(false);
        }

    }, [
        isFormOpen,
        editingEmployee,
        canRead,
        canCreate,
        canUpdate,
    ]);

    /**
     * 데이터 변경으로 현재 페이지가 범위를 벗어난 경우 보정
     */
    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(Math.max(1, totalPages));
        }
    }, [currentPage, totalPages]);

    /**
     * 사원 등록 처리
     */
    async function handleCreateEmployee(
        employeeNumber: string,
        employeeName: string,
        departmentId: number,
        email: string | null | undefined,
        mobilePhone: string | null | undefined,
        birthDate: string | null | undefined,
        hireDate: string,
        employmentStatus: string
    ) {

        // 사원 등록 권한 확인
        if (!canCreate) {
            alert("사원 등록 권한이 없습니다.");
            return;
        }

        try {
            await createEmployeeApi(
                employeeNumber,
                employeeName,
                departmentId,
                email ?? null,
                mobilePhone ?? null,
                birthDate ?? null,
                hireDate,
                employmentStatus,
            );

            alert("사원이 등록되었습니다.");

            setIsFormOpen(false);

            // 등록 후 사원 목록 새로고침
            await loadEmployees(searchKeyword);

        } catch (error) {
            console.error("사원 등록 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사원 등록 중 오류가 발생했습니다."
            );
        }
    }

    /**
     * 사원 수정 팝업 열기
     *
     * @param employee - 수정할 사원 정보
     */
    function handleEditEmployee(employee: Employee) {

        // 사원 조회 및 수정 권한 확인
        if (!canRead || !canUpdate) {
            return;
        }

        setEditingEmployee(employee);
        setIsFormOpen(true);
    }

    /**
     * 사원 정보 수정
     */
    async function handleUpdateEmployee(
        employeeNumber: string,
        employeeName: string,
        departmentId: number,
        email: string | null | undefined,
        mobilePhone: string | null | undefined,
        birthDate: string | null | undefined,
        hireDate: string,
        employmentStatus: string
    ) {

        // 사원 수정 권한 확인
        if (!canUpdate) {
            alert("사원 수정 권한이 없습니다.");
            return;
        }

        if (!editingEmployee) return;

        try {
            await updateEmployeeApi(
                editingEmployee.employee_id,
                employeeNumber,
                employeeName,
                departmentId,

                // 개인정보 수정 권한이 없는 경우 요청에서 제외
                canUpdatePersonal ? email : undefined,
                canUpdatePersonal ? mobilePhone : undefined,
                canUpdatePersonal ? birthDate : undefined,

                hireDate,
                employmentStatus,
            );

            alert("사원 정보가 수정되었습니다.");

            setIsFormOpen(false);
            setEditingEmployee(null);

            // 수정 후 사원 목록 새로고침
            await loadEmployees(searchKeyword);

        } catch (error) {
            console.error("사원 수정 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사원 수정 중 오류가 발생했습니다."
            );
        }
    }

    /**
     * 사원 정보 삭제
     *
     * @param employee - 삭제할 사원 정보
     */
    async function handleDeleteEmployee(employee: Employee) {
        if (deletingRef.current) return;


        // 사원 삭제 권한 확인
        if (!canDelete) {
            alert("사원 삭제 권한이 없습니다.");
            return;
        }

        // 삭제 확인
        const confirmed = window.confirm(
            `${employee.employee_name} 사원을 삭제하시겠습니까?`
        );

        if (!confirmed) return;

        deletingRef.current = true;
        setDeleting(true);
        try {

            // 사원 삭제 API 호출
            await deleteEmployeeApi(employee.employee_id);

            alert("사원이 삭제되었습니다.");

            // 삭제 후 사원 목록 새로고침
            await loadEmployees(searchKeyword);

        } catch (error) {
            console.error("사원 삭제 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사원 삭제 중 오류가 발생했습니다."
            );
        } finally {
            deletingRef.current = false;
            setDeleting(false);
        }
    }

    return (
        <div className="management-page w-full">

            {/* 사원 등록 / 수정 팝업 */}
            {isFormOpen &&
                (
                    editingEmployee
                        ? canRead &&
                        canUpdate &&
                        loadedPermissionKey === readPermissionKey
                        : canCreate
                ) && (
                    <EmployeeForm
                        key={
                            `${editingEmployee?.employee_id ?? "new"}:${readPermissionKey}`
                        }
                        employee={editingEmployee}
                        canCreate={canCreate}
                        canUpdate={canUpdate}
                        canReadPersonal={canReadPersonal}
                        canUpdatePersonal={canUpdatePersonal}
                        onClose={() => {
                            setIsFormOpen(false);
                            setEditingEmployee(null);
                        }}
                        onSave={
                            editingEmployee
                                ? handleUpdateEmployee
                                : handleCreateEmployee
                        }
                    />
                )}

            {/* 페이지 제목 및 등록 버튼 */}
            <div className="page-header">
                <div>
                    <h1 className="page-title">
                        사원 관리
                    </h1>

                    <p className="mt-1 text-sm text-slate-500">
                        사원 정보 및 소속 부서를 관리합니다.
                    </p>
                </div>

                {/* 사원 등록 권한 보유 시 표시 */}
                {canCreate && (
                    <button
                        type="button"
                        onClick={() => {
                            setEditingEmployee(null);
                            setIsFormOpen(true);
                        }}
                        className="btn-primary"
                    >
                        사원 등록
                    </button>
                )}
            </div>

            {/* 사원 검색 */}
            {canRead && (
                <EmployeeSearch
                    onSearch={(keyword) => {

                        // 동일 검색어 재검색
                        if (keyword === searchKeyword) {
                            void loadEmployees(keyword);
                            return;
                        }

                        setSearchKeyword(keyword);
                    }}
                />
            )}

            {/* 사원 목록 */}
            <EmployeeTable
                employees={paginatedEmployees}
                loading={
                    canRead &&
                    (
                        loading ||
                        loadedPermissionKey !== readPermissionKey
                    )
                }
                canReadPersonal={canReadPersonal}
                canUpdate={canRead && canUpdate}
                canDelete={canRead && canDelete}
                onEdit={handleEditEmployee}
                onDelete={handleDeleteEmployee}
            />

            {/* 전체 건수 및 페이지네이션 */}
            {canRead && (
                <div className="pagination">

                    {/* 전체 사원 수 */}
                    <div className="pagination-info">
                        전체 {visibleEmployees.length}건
                    </div>

                    {/* 페이지 이동 */}
                    <div className="pagination-controls">

                        <button
                            type="button"
                            disabled={currentPage === 1}
                            onClick={() => setCurrentPage(currentPage - 1)}
                            className="pagination-button"
                        >
                            이전
                        </button>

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

                        <button
                            type="button"
                            disabled={
                                totalPages === 0 ||
                                currentPage >= totalPages
                            }
                            onClick={() => setCurrentPage(currentPage + 1)}
                            className="pagination-button"
                        >
                            다음
                        </button>

                    </div>
                </div>
            )}
        </div>
    );
}
