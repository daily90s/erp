"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { useAuth } from "@/components/auth/AuthProvider";

import RoleSearch from "@/features/roles/components/RoleSearch";
import RoleTable from "@/features/roles/components/RoleTable";
import RoleForm from "@/features/roles/components/RoleForm";

import {
    getRolesApi,
    createRoleApi,
    updateRoleApi,
    deleteRoleApi,
} from "@/features/roles/api";

import type {
    Role,
    CreateRoleRequest,
    UpdateRoleRequest,
} from "@/features/roles/types";

/**
 * 권한 관리 페이지
 *
 * - 권한 목록 조회
 * - 권한 코드 및 권한명 검색
 * - 권한 등록 및 수정 (ADMIN)
 * - 권한 삭제 (ADMIN)
 * - 페이지당 10건 표시
 */
export default function RolesPage() {
    const { hasRole } = useAuth();
    const isAdmin = hasRole("ADMIN");

    const [roles, setRoles] = useState<Role[]>([]);
    const [keyword, setKeyword] = useState("");
    const [page, setPage] = useState(1);

    const [formOpen, setFormOpen] = useState(false);
    const [selectedRole, setSelectedRole] = useState<Role | null>(null);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const pageSize = 10;

    /**
     * 권한 목록 새로고침
     */
    const loadRoles = useCallback(async () => {
        try {
            setError("");
            const data = await getRolesApi();
            setRoles(data);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "권한 목록을 불러오지 못했습니다."
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadRoles();
    }, [loadRoles]);

    /**
     * 검색 결과
     */
    const filteredRoles = useMemo(() => {
        const search = keyword.toLowerCase();

        return roles.filter((role) =>
            role.role_code.toLowerCase().includes(search) ||
            role.role_name.toLowerCase().includes(search)
        );
    }, [roles, keyword]);

    const totalPages = Math.max(
        1,
        Math.ceil(filteredRoles.length / pageSize)
    );

    const currentPage = Math.min(page, totalPages);

    const pagedRoles = filteredRoles.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    /**
     * 검색
     */
    function handleSearch(value: string) {
        setKeyword(value.trim());
        setPage(1);
    }

    /**
     * 등록 모달 열기
     */
    function handleOpenCreate() {
        if (!isAdmin) return;

        setSelectedRole(null);
        setFormOpen(true);
    }

    /**
     * 수정 모달 열기
     */
    function handleOpenEdit(role: Role) {
        if (!isAdmin) return;

        setSelectedRole(role);
        setFormOpen(true);
    }

    /**
     * 모달 닫기
     */
    function handleCloseForm() {
        setFormOpen(false);
        setSelectedRole(null);
    }

    /**
     * 권한 등록
     */
    async function handleCreate(data: CreateRoleRequest) {
        if (!isAdmin) return;

        await createRoleApi(data);
        await loadRoles();
        handleCloseForm();

        alert("권한이 등록되었습니다.");
    }

    /**
     * 권한 수정
     */
    async function handleUpdate(
        roleId: number,
        data: UpdateRoleRequest
    ) {
        if (!isAdmin) return;

        await updateRoleApi(roleId, data);
        await loadRoles();
        handleCloseForm();

        alert("권한이 수정되었습니다.");
    }

    /**
     * 권한 삭제
     */
    async function handleDelete(role: Role) {
        if (!isAdmin) return;

        const confirmed = window.confirm(
            `[${role.role_name}] 권한을 삭제하시겠습니까?`
        );

        if (!confirmed) return;

        try {
            await deleteRoleApi(role.role_id);
            await loadRoles();
            alert("권한이 삭제되었습니다.");
        } catch (error) {
            alert(
                error instanceof Error
                    ? error.message
                    : "권한 삭제 중 오류가 발생했습니다."
            );
        }
    }

    return (
        <section className="management-page w-full">

            {/* 페이지 제목 및 등록 버튼 */}
            <div className="page-header">
                <h1 className="page-title">권한 관리</h1>

                {isAdmin && (
                    <button
                        type="button"
                        className="btn-primary"
                        onClick={handleOpenCreate}
                    >
                        권한 등록
                    </button>
                )}
            </div>

            {/* 권한 검색 */}
            <RoleSearch onSearch={handleSearch} />

            {/* 오류 메시지 */}
            {error && (
                <p className="error-message" role="alert">
                    {error}
                </p>
            )}

            {/* 권한 목록 */}
            {loading ? (
                <p className="loading-message">
                    조회 중입니다...
                </p>
            ) : (
                <>
                    <RoleTable
                        roles={pagedRoles}
                        onEdit={handleOpenEdit}
                        onDelete={handleDelete}
                        canEdit={isAdmin}
                    />

                    {/* 페이지네이션 */}
                    <div className="pagination">

                        <span className="pagination-info">
                            총 {filteredRoles.length}건
                        </span>

                        <div className="pagination-controls">

                            {/* 이전 페이지 */}
                            <button
                                type="button"
                                className="pagination-button"
                                disabled={currentPage === 1}
                                onClick={() =>
                                    setPage(currentPage - 1)
                                }
                            >
                                이전
                            </button>

                            {/* 현재 페이지 */}
                            <span>
                                {currentPage} / {totalPages}
                            </span>

                            {/* 다음 페이지 */}
                            <button
                                type="button"
                                className="pagination-button"
                                disabled={currentPage === totalPages}
                                onClick={() =>
                                    setPage(currentPage + 1)
                                }
                            >
                                다음
                            </button>

                        </div>
                    </div>
                </>
            )}

            {/* 권한 등록 및 수정 팝업 */}
            {isAdmin && formOpen && (
                <RoleForm
                    key={selectedRole?.role_id ?? "create"}
                    role={selectedRole}
                    onClose={handleCloseForm}
                    onCreate={handleCreate}
                    onUpdate={handleUpdate}
                />
            )}

        </section>
    );
}