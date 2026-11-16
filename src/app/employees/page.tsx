"use client";

import { useEffect, useState } from "react";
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
 * 사원 목록 조회, 검색 및 페이징 기능
 */
export default function EmployeesPage() {

    // 사원 목록 상태
    const [employees, setEmployees] = useState<Employee[]>([]);

    // 목록 조회 진행 여부
    const [loading, setLoading] = useState(true);

    // 현재 페이지
    const [currentPage, setCurrentPage] = useState(1);

    // 페이지당 표시 건수
    const pageSize = 10;

    // 전체 페이지 수
    const totalPages = Math.ceil(employees.length / pageSize);

    // 현재 페이지에 표시할 사원 목록
    const paginatedEmployees = employees.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    // 사원 등록 팝업 표시 여부
    const [isFormOpen, setIsFormOpen] = useState(false);

    // 수정할 사원 정보
    const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);

    /**
     * 사원 목록 조건 조회
     *
     * @param keyword - 사번 또는 사원명 검색어
     */
    async function loadEmployees(keyword: string = "") {
        try {
            setLoading(true);

            // 사원 목록 API 호출
            const data = await getEmployeesApi(keyword);

            // 조회 결과 저장
            setEmployees(data);

            // 검색 후 첫 페이지로 이동
            setCurrentPage(1);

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

    /**
     * 페이지 최초 진입 시 전체 사원 목록 조회
     */
    useEffect(() => {
        void loadEmployees();
    }, []);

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
        email: string | null,
        mobilePhone: string | null,
        hireDate: string,
        employmentStatus: string
    ) {
        try {
            await createEmployeeApi(
                employeeNumber,
                employeeName,
                departmentId,
                email,
                mobilePhone,
                hireDate,
                employmentStatus
            );

            alert("사원이 등록되었습니다.");

            setIsFormOpen(false);

            // 등록 후 사원 목록 새로고침
            await loadEmployees();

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
        email: string | null,
        mobilePhone: string | null,
        hireDate: string,
        employmentStatus: string
    ) {
        if (!editingEmployee) return;

        try {
            await updateEmployeeApi(
                editingEmployee.employee_id,
                employeeNumber,
                employeeName,
                departmentId,
                email,
                mobilePhone,
                hireDate,
                employmentStatus
            );

            alert("사원 정보가 수정되었습니다.");

            setIsFormOpen(false);
            setEditingEmployee(null);

            await loadEmployees();
        } catch (error) {
            alert(
                error instanceof Error
                    ? error.message
                    : "사원 수정 중 오류가 발생했습니다."
            );

            throw error;
        }
    }

    /**
     * 사원 정보 삭제
     *
     * @param employee - 삭제할 사원 정보
     */
    async function handleDeleteEmployee(employee: Employee) {

        // 삭제 확인
        const confirmed = window.confirm(
            `${employee.employee_name} 사원을 삭제하시겠습니까?`
        );

        if (!confirmed) return;

        try {
            // 사원 삭제 API 호출
            await deleteEmployeeApi(employee.employee_id);

            alert("사원이 삭제되었습니다.");

            // 삭제 후 사원 목록 새로고침
            await loadEmployees();

        } catch (error) {
            console.error("사원 삭제 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사원 삭제 중 오류가 발생했습니다."
            );
        }
    }

    return (
        <div className="w-full space-y-6">

            {/* 사원 등록 팝업 */}
            {isFormOpen && (
                <EmployeeForm
                    key={editingEmployee?.employee_id ?? "new"}
                    employee={editingEmployee}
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

            {/* 페이지 제목 */}
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-slate-800">
                        사원 관리
                    </h1>
                    <p className="mt-1 text-sm text-slate-500">
                        사원 정보 및 소속 부서를 관리합니다.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={() => {
                        setEditingEmployee(null);
                        setIsFormOpen(true);
                    }}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                >
                    사원 등록
                </button>
            </div>

            {/* 사원 검색 */}
            <EmployeeSearch
                onSearch={(keyword) => {
                    void loadEmployees(keyword);
                }}
            />

            {/* 사원 목록 */}
            <EmployeeTable
                employees={paginatedEmployees}
                loading={loading}
                onEdit={handleEditEmployee}
                onDelete={handleDeleteEmployee}
            />

            {/* 목록 하단: 전체 건수 및 페이징 */}
            <div className="flex items-center justify-between">

                {/* 전체 사원 수 */}
                <div className="text-sm text-slate-500">
                    전체 {employees.length}건
                </div>

                {/* 페이지 이동 */}
                <div className="flex items-center gap-2">

                    <button
                        type="button"
                        disabled={currentPage === 1}
                        onClick={() => setCurrentPage(currentPage - 1)}
                        className="rounded border border-slate-300 px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-40"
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
                            className={`rounded border px-3 py-1 text-sm ${
                                currentPage === page
                                    ? "border-blue-600 bg-blue-600 text-white"
                                    : "border-slate-300 bg-white text-slate-700"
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
                        className="rounded border border-slate-300 px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        다음
                    </button>

                </div>
            </div>
        </div>
    );
}