"use client";

import { useEffect, useState } from "react";
import type { Department } from "@/features/departments/types"; // 부서 정보 타입
import DepartmentTable from "@/features/departments/components/DepartmentTable"; //부서 목록 테이블
import DepartmentForm from "@/features/departments/components/DepartmentForm"; // 부서 CRUD
import DepartmentSearch from "@/features/departments/components/DepartmentSearch"; // 부서 조건 검색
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
 */
export default function DepartmentsPage() {
    // 조회된 부서 목록을 저장하는 상태
    const [departments, setDepartments] = useState<Department[]>([]);

    // 부서 등록창 표시 여부
    const [isRegisterOpen, setIsRegisterOpen] = useState(false);

    // 등록할 부서 코드
    const [departmentCode, setDepartmentCode] = useState("");

    // 등록할 부서명
    const [departmentName, setDepartmentName] = useState("");

    // API 호출 중 여부
    const [loading, setLoading] = useState(true);

    // 수정 버튼을 클릭했을 때 선택한 부서 정보 저장
    // null은 현재 선택된 부서가 없다는 의미
    const [editingDepartment, setEditingDepartment] =
        useState<Department | null>(null);

    // 부서 검색 조건
    const [searchKeyword, setSearchKeyword] = useState("");

    // 신규 등록할 부서 정보
    const [newDepartment, setNewDepartment] = useState<Department>({
        department_id: 0,
        department_code: "",
        department_name: "",
        use_yn: "Y",
    });

    // 현재 페이지 번호
    const [currentPage, setCurrentPage] = useState(1);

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
     * 부서 목록 조회 및 화면 상태 갱신
     *
     * api.ts에서 부서 목록을 가져와
     * departments 상태에 저장합니다.
     *
     * @returns Promise<void>
     */
    async function fetchDepartments(keyword: string = ""): Promise<void> {
        try {
            setLoading(true);

            // 부서 목록 조회 API 호출
            const data = await getDepartmentsApi(keyword);

            // 조회 결과를 화면 상태에 저장
            setDepartments(data);

        } catch (error) {
            console.error("부서 조회 오류:", error);

        } finally {
            setLoading(false);
        }
    }

    // 화면이 처음 표시될 때 부서 목록 조회
    useEffect(() => {
        void fetchDepartments();
    }, []);

    /**
     * 부서 등록 처리
     *
     * 입력값을 검증하고 등록 API를 호출합니다.
     * 등록 성공 시 입력값을 초기화하고 목록을 다시 조회합니다.
     *
     * @returns Promise<void>
     */
    async function handleRegisterDepartment(): Promise<void> {
        const code = newDepartment.department_code.trim();
        const name = newDepartment.department_name.trim();

        // 필수 입력값 검증
        if (!code || !name) {
            alert("부서 코드와 부서명을 입력해주세요.");
            return;
        }

        try {
            // 부서 등록 API 호출
            await createDepartmentApi(code, name,newDepartment.use_yn);

            alert("부서가 등록되었습니다.");

            // 등록 입력값 초기화
            setNewDepartment({
                department_id: 0,
                department_code: "",
                department_name: "",
                use_yn: "Y",
            });

            // 등록 팝업 닫기
            setIsRegisterOpen(false);

            // 부서 목록 다시 조회
            await fetchDepartments();

        } catch (error) {
            console.error("부서 등록 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "부서 등록 중 오류가 발생했습니다."
            );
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
        if (!editingDepartment) return;

        const departmentCode = editingDepartment.department_code.trim();
        const departmentName = editingDepartment.department_name.trim();

        // 필수 입력값 검증
        if (!departmentCode || !departmentName) {
            alert("부서 코드와 부서명을 입력해주세요.");
            return;
        }

        try {
            // 수정 API 호출
            await updateDepartmentApi(
                editingDepartment.department_id,
                departmentCode,
                departmentName,
                editingDepartment.use_yn
            );

            alert("부서 정보가 수정되었습니다.");

            // 수정 팝업 닫기
            setEditingDepartment(null);

            // 부서 목록 새로고침
            await fetchDepartments();

        } catch (error) {
            console.error("부서 수정 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "부서 수정 중 오류가 발생했습니다."
            );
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
        if (!editingDepartment) return;

        // 삭제 여부 확인
        const confirmed = window.confirm(
            `${editingDepartment.department_name} 부서를 삭제하시겠습니까?`
        );

        if (!confirmed) return;

        try {
            // 부서 삭제 API 호출
            await deleteDepartmentApi(editingDepartment.department_id);

            alert("부서가 삭제되었습니다.");

            // 수정 팝업 닫기
            setEditingDepartment(null);

            // 부서 목록 다시 조회
            await fetchDepartments();

        } catch (error) {
            console.error("부서 삭제 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "부서 삭제 중 오류가 발생했습니다."
            );
        }
    }

    return (
        <div className="w-full">
            {/* 화면 제목 및 등록 버튼 */}
            <div className="mb-6 flex items-center justify-between">
                <h1 className="text-2xl font-bold text-slate-800">
                    부서 관리
                </h1>

                <button
                    type="button"
                    onClick={() => setIsRegisterOpen(true)}
                    className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                >
                    + 부서 등록
                </button>
            </div>

            {/* 부서 조건 조회 */}
            <DepartmentSearch
                onSearch={(keyword) => {
                    // 검색 조건 저장
                    setSearchKeyword(keyword);

                    // 검색 시 첫 페이지로 이동
                    setCurrentPage(1);

                    // 검색 조건에 맞는 부서 목록 조회
                    void fetchDepartments(keyword);
                }}
            />

            {/* 부서 목록 테이블 조회 */}
            <DepartmentTable
                departments={paginatedDepartments}
                loading={loading}
                onEdit={(department) => {
                    setEditingDepartment(department);
                }}
            />

            {/* 전체 건수 및 페이지 이동 */}
            <div className="mt-4 flex items-center justify-between">

                {/* 전체 부서 건수 */}
                <div className="text-sm text-slate-600">
                    전체 {departments.length}건
                </div>

                {/* 페이지 이동 */}
                <div className="flex items-center gap-2">

                    {/* 이전 페이지 */}
                    <button
                        type="button"
                        onClick={() => setCurrentPage(currentPage - 1)}
                        disabled={currentPage === 1}
                        className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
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
                            className={`rounded border px-3 py-1 ${
                                currentPage === page
                                    ? "border-blue-600 bg-blue-600 text-white"
                                    : "border-slate-300 hover:bg-slate-100"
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
                        className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
                    >
                        다음
                    </button>

                </div>
            </div>

            {/* 부서 등록 팝업 */}
            {isRegisterOpen && (
                <DepartmentForm
                    mode="create"
                    department={newDepartment}
                    onChange={setNewDepartment}
                    onClose={() => setIsRegisterOpen(false)}
                    onSave={handleRegisterDepartment}
                />
            )}

            {/* 부서 수정 팝업 */}
            {editingDepartment && (
                <DepartmentForm
                    mode="edit"
                    department={editingDepartment}
                    onChange={setEditingDepartment}
                    onClose={() => setEditingDepartment(null)}
                    onSave={handleUpdateDepartment}
                    onDelete={handleDeleteDepartment}
                />
            )}
        </div>
    );
}