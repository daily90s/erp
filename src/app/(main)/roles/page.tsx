"use client";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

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
 * - 상세 기능 권한에 따른 등록, 수정, 삭제
 * - 시스템 권한 보호
 * - 페이지당 10건 표시
 */
export default function RolesPage() {

    // 공통 인증 Context에서 상세 기능 권한 확인
    const { hasPermission } = useAuth();

    // 권한 관리 상세 기능 권한
    const canRead = hasPermission("ROLE_READ");
    const canCreate = hasPermission("ROLE_CREATE");
    const canUpdate = hasPermission("ROLE_UPDATE");
    const canDelete = hasPermission("ROLE_DELETE");

    // 권한 목록 및 검색 상태
    const [roles, setRoles] = useState<Role[]>([]);
    const [keyword, setKeyword] = useState("");
    const [page, setPage] = useState(1);

    // 등록 및 수정 팝업 상태
    const [formOpen, setFormOpen] = useState(false);
    const [selectedRole, setSelectedRole] =
        useState<Role | null>(null);

    // 조회 및 오류 상태
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // 이전 조회 요청의 응답 반영 방지
    const requestIdRef = useRef(0);

    // 페이지당 표시 건수
    const pageSize = 10;

    /**
     * 시스템 권한 여부 확인
     *
     * ADMIN 및 USER 권한은 삭제할 수 없습니다.
     */
    function isSystemRole(role: Role): boolean {
        return (
            role.role_code === "ADMIN" ||
            role.role_code === "USER"
        );
    }

    /**
     * 권한 목록 새로고침
     */
    const loadRoles = useCallback(async () => {

        // 새로운 조회 요청 번호 생성
        const requestId = ++requestIdRef.current;

        // 조회 권한이 없는 경우 API 호출 차단
        if (!canRead) {
            setRoles([]);
            setError("");
            setLoading(false);
            return;
        }

        try {
            setLoading(true);
            setError("");

            // 권한 목록 API 호출
            const data = await getRolesApi();

            // 이전 조회 요청의 응답은 반영하지 않음
            if (requestId !== requestIdRef.current) {
                return;
            }

            setRoles(data);

        } catch (err) {

            if (requestId !== requestIdRef.current) {
                return;
            }

            setRoles([]);

            setError(
                err instanceof Error
                    ? err.message
                    : "권한 목록을 불러오지 못했습니다."
            );

        } finally {

            if (requestId === requestIdRef.current) {
                setLoading(false);
            }
        }

    }, [canRead]);

    /**
     * 페이지 최초 진입 및 조회 권한 변경 처리
     */
    useEffect(() => {

        // 이전 조회 요청 무효화
        requestIdRef.current += 1;

        // 기존 조회 상태 초기화
        setRoles([]);
        setError("");
        setPage(1);

        if (!canRead) {
            setLoading(false);
            return;
        }

        void loadRoles();

        return () => {
            // 컴포넌트 종료 또는 권한 변경 시
            // 이전 조회 요청의 응답 반영 방지
            requestIdRef.current += 1;
        };

    }, [canRead, loadRoles]);

    /**
     * 등록 및 수정 권한 변경 시 팝업 접근 제어
     */
    useEffect(() => {

        if (!formOpen) {
            return;
        }

        // 수정 팝업 접근 권한 확인
        if (selectedRole) {

            if (!canRead || !canUpdate) {
                setFormOpen(false);
                setSelectedRole(null);
            }

            return;
        }

        // 등록 팝업 접근 권한 확인
        if (!canCreate) {
            setFormOpen(false);
        }

    }, [
        formOpen,
        selectedRole,
        canRead,
        canCreate,
        canUpdate,
    ]);

    /**
     * 검색 결과
     *
     * 조회 권한이 있는 경우에만 목록 사용
     */
    const filteredRoles = useMemo(() => {

        if (!canRead) {
            return [];
        }

        const search = keyword.toLowerCase();

        return roles.filter((role) =>
            role.role_code.toLowerCase().includes(search) ||
            role.role_name.toLowerCase().includes(search)
        );

    }, [roles, keyword, canRead]);

    // 전체 페이지 수
    const totalPages = Math.max(
        1,
        Math.ceil(filteredRoles.length / pageSize)
    );

    // 현재 페이지 범위 보정
    const currentPage = Math.min(page, totalPages);

    // 현재 페이지에 표시할 권한 목록
    const pagedRoles = filteredRoles.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    /**
     * 권한 검색
     */
    function handleSearch(value: string) {

        if (!canRead) {
            return;
        }

        setKeyword(value.trim());
        setPage(1);
    }

    /**
     * 등록 모달 열기
     */
    function handleOpenCreate() {

        // 권한 등록 권한 확인
        if (!canCreate) {
            return;
        }

        setSelectedRole(null);
        setFormOpen(true);
    }

    /**
     * 수정 모달 열기
     */
    function handleOpenEdit(role: Role) {

        // 권한 조회 및 수정 권한 확인
        if (!canRead || !canUpdate) {
            return;
        }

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
    async function handleCreate(
        data: CreateRoleRequest
    ) {

        // 권한 등록 권한 확인
        if (!canCreate) {
            throw new Error("권한 등록 권한이 없습니다.");
        }

        await createRoleApi(data);

        handleCloseForm();

        alert("권한이 등록되었습니다.");

        // 등록 후 권한 목록 새로고침
        await loadRoles();
    }

    /**
     * 권한 수정
     */
    async function handleUpdate(
        roleId: number,
        data: UpdateRoleRequest
    ) {

        // 권한 조회 및 수정 권한 확인
        if (!canRead || !canUpdate) {
            throw new Error("권한 수정 권한이 없습니다.");
        }

        await updateRoleApi(roleId, data);

        handleCloseForm();

        alert("권한이 수정되었습니다.");

        // 수정 후 권한 목록 새로고침
        await loadRoles();
    }

    /**
     * 권한 삭제
     */
    async function handleDelete(role: Role) {

        // 권한 조회 및 삭제 권한 확인
        if (!canRead || !canDelete) {
            alert("권한 삭제 권한이 없습니다.");
            return;
        }

        // 시스템 권한 삭제 방지
        if (isSystemRole(role)) {
            alert("시스템 권한은 삭제할 수 없습니다.");
            return;
        }

        // 삭제 확인
        const confirmed = window.confirm(
            `[${role.role_name}] 권한을 삭제하시겠습니까?`
        );

        if (!confirmed) return;

        try {

            // 권한 삭제 API 호출
            await deleteRoleApi(role.role_id);

            alert("권한이 삭제되었습니다.");

            // 삭제 후 권한 목록 새로고침
            await loadRoles();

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
                <h1 className="page-title">
                    권한 관리
                </h1>

                {/* 권한 등록 권한 보유 시 표시 */}
                {canCreate && (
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
            {canRead && (
                <RoleSearch onSearch={handleSearch} />
            )}

            {/* 오류 메시지 */}
            {canRead && error && (
                <p className="error-message" role="alert">
                    {error}
                </p>
            )}

            {/* 권한 목록 */}
            {canRead && loading ? (
                <p className="loading-message">
                    조회 중입니다...
                </p>
            ) : (
                <>
                    <RoleTable
                        roles={pagedRoles}
                        onEdit={handleOpenEdit}
                        onDelete={handleDelete}
                        canUpdate={canRead && canUpdate}
                        canDelete={canRead && canDelete}
                    />

                    {/* 페이지네이션 */}
                    {canRead && (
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
                                    disabled={
                                        currentPage === totalPages
                                    }
                                    onClick={() =>
                                        setPage(currentPage + 1)
                                    }
                                >
                                    다음
                                </button>

                            </div>
                        </div>
                    )}
                </>
            )}

            {/* 권한 등록 및 수정 팝업 */}
            {formOpen &&
                (
                    selectedRole
                        ? canRead && canUpdate
                        : canCreate
                ) && (
                    <RoleForm
                        key={selectedRole?.role_id ?? "create"}
                        role={selectedRole}
                        canCreate={canCreate}
                        canUpdate={canUpdate}
                        onClose={handleCloseForm}
                        onCreate={handleCreate}
                        onUpdate={handleUpdate}
                    />
                )}

        </section>
    );
}