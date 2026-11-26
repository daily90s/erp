"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";

import UserSearch from "@/features/users/components/UserSearch";
import UserTable from "@/features/users/components/UserTable";
import UserForm from "@/features/users/components/UserForm";

import type { User } from "@/features/users/types";

import {
    getUsersApi,
    createUserApi,
    updateUserApi,
} from "@/features/users/api";

/**
 * 사용자 관리 페이지
 *
 * - 사용자 목록 조회
 * - 로그인 ID 및 사원명 검색
 * - 사용자 등록 및 수정
 * - 사용자 활성화 및 비활성화
 * - 페이징 처리
 * - ADMIN 권한에 따른 관리 기능 제어
 */
export default function UsersPage() {

    // 공통 인증 Context에서 관리자 권한 확인
    const { hasRole } = useAuth();
    const isAdmin = hasRole("ADMIN");

    // 사용자 목록 상태
    const [users, setUsers] = useState<User[]>([]);

    // 목록 조회 진행 여부
    const [loading, setLoading] = useState(true);

    // 현재 페이지
    const [currentPage, setCurrentPage] = useState(1);

    // 페이지당 표시 건수
    const pageSize = 10;

    // 사용자 등록 및 수정 팝업 표시 여부
    const [isFormOpen, setIsFormOpen] = useState(false);

    // 수정할 사용자 정보
    const [editingUser, setEditingUser] = useState<User | null>(null);

    // 현재 검색어
    const [searchKeyword, setSearchKeyword] = useState("");

    // 전체 페이지 수
    const totalPages = Math.ceil(users.length / pageSize);

    // 현재 페이지에 표시할 사용자 목록
    const paginatedUsers = users.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    /**
     * 관리자 권한이 없는 경우
     * 열려 있는 사용자 등록 및 수정 팝업 닫기
     */
    useEffect(() => {
        if (!isAdmin) {
            setIsFormOpen(false);
            setEditingUser(null);
        }
    }, [isAdmin]);

    /**
     * 사용자 목록 조회
     *
     * @param keyword - 로그인 ID 또는 사원명 검색어
     */
    async function loadUsers(keyword: string = "") {

        try {
            setLoading(true);

            // 사용자 목록 API 호출
            const data = await getUsersApi();

            // 검색 조건에 따른 사용자 목록 필터링
            const filteredUsers = keyword
                ? data.filter((user) =>
                    user.login_id
                        .toLowerCase()
                        .includes(keyword.toLowerCase()) ||
                    user.employees.employee_name
                        .includes(keyword)
                )
                : data;

            // 조회 결과 저장
            setUsers(filteredUsers);

            // 검색 후 첫 페이지로 이동
            setCurrentPage(1);

        } catch (error) {
            console.error("사용자 목록 조회 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사용자 목록 조회 중 오류가 발생했습니다."
            );

        } finally {
            setLoading(false);
        }
    }

    /**
     * 페이지 최초 진입 시 사용자 목록 조회
     */
    useEffect(() => {
        void loadUsers();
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
     * 사용자 등록 처리
     *
     * @param employeeId - 소속 사원 ID
     * @param loginId - 로그인 ID
     * @param password - 초기 비밀번호
     */
    async function handleCreateUser(
        employeeId: number,
        loginId: string,
        password: string
    ) {
        // 관리자 권한 검사
        if (!isAdmin) {
            alert("해당 작업을 수행할 권한이 없습니다.");
            return;
        }

        try {
            await createUserApi({
                employee_id: employeeId,
                login_id: loginId,
                password,
            });

            alert("사용자가 등록되었습니다.");

            setIsFormOpen(false);

            // 등록 후 사용자 목록 새로고침
            await loadUsers(searchKeyword);

        } catch (error) {
            console.error("사용자 등록 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사용자 등록 중 오류가 발생했습니다."
            );

            throw error;
        }
    }

    /**
     * 사용자 수정 팝업 열기
     *
     * @param user - 수정할 사용자 정보
     */
    function handleEditUser(user: User) {
        // 관리자 권한 검사
        if (!isAdmin) return;

        setEditingUser(user);
        setIsFormOpen(true);
    }

    /**
     * 사용자 정보 수정
     *
     * @param loginId - 변경할 로그인 ID
     * @param isActive - 계정 활성화 여부
     */
    async function handleUpdateUser(
        loginId: string,
        isActive: boolean
    ) {
        // 관리자 권한 검사
        if (!isAdmin) {
            alert("해당 작업을 수행할 권한이 없습니다.");
            return;
        }

        if (!editingUser) return;

        try {
            await updateUserApi(
                editingUser.user_id,
                {
                    login_id: loginId,
                    is_active: isActive,
                }
            );

            alert("사용자 정보가 수정되었습니다.");

            setIsFormOpen(false);
            setEditingUser(null);

            // 수정 후 사용자 목록 새로고침
            await loadUsers(searchKeyword);

        } catch (error) {
            console.error("사용자 수정 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사용자 수정 중 오류가 발생했습니다."
            );

            throw error;
        }
    }

    /**
     * 사용자 계정 비활성화
     *
     * @param user - 비활성화할 사용자 정보
     */
    async function handleDeactivateUser(user: User) {

        // 관리자 권한 검사
        if (!isAdmin) {
            alert("해당 작업을 수행할 권한이 없습니다.");
            return;
        }

        // 비활성화 확인
        const confirmed = window.confirm(
            `${user.login_id} 계정을 비활성화하시겠습니까?`
        );

        if (!confirmed) return;

        try {
            // 기존 사용자 수정 API 활용
            await updateUserApi(
                user.user_id,
                {
                    login_id: user.login_id,
                    is_active: false,
                }
            );

            alert("사용자 계정이 비활성화되었습니다.");

            // 비활성화 후 목록 새로고침
            await loadUsers(searchKeyword);

        } catch (error) {
            console.error("사용자 비활성화 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사용자 비활성화 중 오류가 발생했습니다."
            );
        }
    }

    return (
        <div className="management-page w-full">

            {/* 사용자 등록 및 수정 팝업 */}
            {isAdmin && isFormOpen && (
                <UserForm
                    key={editingUser?.user_id ?? "new"}
                    user={editingUser}
                    users={users}
                    onClose={() => {
                        setIsFormOpen(false);
                        setEditingUser(null);
                    }}
                    onCreate={handleCreateUser}
                    onUpdate={handleUpdateUser}
                />
            )}

            {/* 페이지 제목 및 등록 버튼 */}
            <div className="page-header">
                <div>
                    <h1 className="page-title">
                        사용자 관리
                    </h1>

                    <p className="mt-1 text-sm text-slate-500">
                        ERP 로그인 계정 및 사용자 정보를 관리합니다.
                    </p>
                </div>

                {/* 관리자에게만 사용자 등록 버튼 표시 */}
                {isAdmin && (
                    <button
                        type="button"
                        onClick={() => {
                            setEditingUser(null);
                            setIsFormOpen(true);
                        }}
                        className="btn-primary"
                    >
                        사용자 등록
                    </button>
                )}
            </div>

            {/* 사용자 검색 */}
            <UserSearch
                onSearch={(keyword) => {
                    setSearchKeyword(keyword);
                    void loadUsers(keyword);
                }}
            />

            {/* 사용자 목록 */}
            <UserTable
                users={paginatedUsers}
                loading={loading}
                onEdit={handleEditUser}
                onDeactivate={handleDeactivateUser}
                canEdit={isAdmin}
            />

            {/* 전체 건수 및 페이지 이동 */}
            <div className="pagination">

                {/* 전체 사용자 수 */}
                <div className="pagination-info">
                    전체 {users.length}건
                </div>

                {/* 페이지 이동 */}
                <div className="pagination-controls">

                    {/* 이전 페이지 */}
                    <button
                        type="button"
                        disabled={currentPage === 1}
                        onClick={() => setCurrentPage(currentPage - 1)}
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
        </div>
    );
}