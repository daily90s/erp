"use client";

import PageHeader from "@/components/common/PageHeader";
import Pagination from "@/components/common/Pagination";

import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";
import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import { useAuth } from "@/components/providers/AuthProvider";

import UserSearch from "@/features/users/components/UserSearch";
import UserTable from "@/features/users/components/UserTable";
import UserForm from "@/features/users/components/UserForm";

import {
    getUserRegistrationStatus,
    type User,
    type UserManagementRow,
    type UserRegistrationFilter,
} from "@/features/users/types";

import {
    getUserManagementRowsApi,
    updateUserApi,
} from "@/features/users/api";
import { useWorkspace } from "@/features/workspace/context";

/**
 * 사용자 관리 페이지
 *
 * - 사용자 목록 조회
 * - 사번, 사원명, 로그인 아이디, 소속부서 검색
 * - 전체 사원의 회원가입 상태 확인 및 가입 계정 수정
 * - 사용자 활성화 및 비활성화
 * - 페이징 처리
 * - 상세 기능 권한에 따른 접근 제어
 * - 관리자 계정 보호
 */
export default function UsersPage() {

    // 페이지 이동 Router
    const { openTab } = useWorkspace();

    // 작업 탭 재진입 시 인사관리에서 등록된 최신 사원 목록 조회
    const isWorkspaceActive = useWorkspaceTabActive();

    // 공통 인증 Context
    const { user, hasRole, hasMenu, hasPermission } = useAuth();

    // 현재 로그인 사용자 ID
    const currentUserId = user?.userId ?? null;

    // 상세 기능 권한
    const canRead = hasPermission("SYS_USER_READ");
    const canUpdate = hasPermission("SYS_USER_UPDATE");

    // 사용자 권한 관리 화면 접근 가능 여부
    const canManageRoles =
        canRead &&
        hasMenu("SYS_PERMISSION_USER") &&
        hasPermission("SYS_PERMISSION_USER_READ");

    // ADMIN 계정 보호 정책에만 사용
    const isAdmin = hasRole("ADMIN");

    // 전체 사용자 목록 상태
    const [users, setUsers] = useState<UserManagementRow[]>([]);

    // 목록 조회 진행 여부
    const [loading, setLoading] = useState(true);

    // 이전 조회 요청의 응답 반영 방지
    const requestIdRef = useRef(0);

    const [deactivating, setDeactivating] = useState(false);
    const deactivatingRef = useRef(false);
    useWorkspaceTabStatus({ isDirty: false, isSaving: deactivating });


    // 현재 페이지
    const [currentPage, setCurrentPage] = useState(1);

    // 페이지당 표시 건수
    const pageSize = 10;

    // 가입 계정 수정 팝업 표시 여부
    const [isFormOpen, setIsFormOpen] = useState(false);

    // 수정할 사용자 정보
    const [editingUser, setEditingUser] =
        useState<User | null>(null);

    // 현재 검색어
    const [searchKeyword, setSearchKeyword] = useState("");

    /**
     * 조회 권한이 있는 경우에만 사용자 목록 사용
     */
    const visibleUsers = canRead ? users : [];

    // 회원가입 상태 검색 조건
    const [registrationFilter, setRegistrationFilter] =
        useState<UserRegistrationFilter>("ALL");

    /**
     * 사원 정보와 실제 계정 정보를 기준으로 검색합니다.
     * 미가입 사원은 로그인 ID가 없으므로 빈 문자열로 비교합니다.
     */
    const normalizedKeyword = searchKeyword.trim().toLowerCase();

    const filteredUsers = visibleUsers.filter((item) => {
        const matchesRegistration =
            registrationFilter === "ALL" ||
            getUserRegistrationStatus(item) === registrationFilter;

        const matchesKeyword =
            item.employee_number.toLowerCase().includes(normalizedKeyword) ||
            item.employee_name.toLowerCase().includes(normalizedKeyword) ||
            (item.account?.login_id ?? "").toLowerCase().includes(normalizedKeyword) ||
            (item.departments?.department_name ?? "")
                .toLowerCase()
                .includes(normalizedKeyword);

        return matchesRegistration && matchesKeyword;
    });

    // 전체 페이지 수
    const totalPages = Math.ceil(
        filteredUsers.length / pageSize
    );

    // 현재 페이지에 표시할 사용자 목록
    const paginatedUsers = filteredUsers.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    /**
     * 대상 사용자 계정의 수정 가능 여부 확인
     *
     * ADMIN 계정은 ADMIN만 수정할 수 있습니다.
     *
     * @param targetUser - 수정 대상 사용자
     */
    const canEditUser = useCallback(
        (targetUser: User): boolean => {

            if (!canRead || !canUpdate) {
                return false;
            }

            // 서버의 ADMIN 보호 판정을 사용하며, 누락 시 변경을 차단합니다.
            if (!isAdmin && targetUser.is_protected_admin !== false) {
                return false;
            }

            return true;
        },
        [canRead, canUpdate, isAdmin]
    );

    /**
     * 대상 사용자 계정의 비활성화 가능 여부 확인
     *
     * 자신의 계정은 비활성화할 수 없습니다.
     *
     * @param targetUser - 비활성화 대상 사용자
     */
    function canDeactivateUser(
        targetUser: User
    ): boolean {

        return (
            canEditUser(targetUser) &&
            targetUser.is_active &&
            currentUserId !== null &&
            targetUser.user_id !== currentUserId
        );
    }

    /**
     * 사용자 목록 조회
     *
     * 전체 사용자 목록을 조회하고
     * 검색 조건은 화면에서 별도로 적용합니다.
     */
    const fetchUsers = useCallback(async () => {

        // 새로운 조회 요청 번호 생성
        const requestId = ++requestIdRef.current;

        // 조회 권한이 없는 경우 API 호출 차단
        if (!canRead) {
            return;
        }

        // 전체 사용자 목록 API 호출
        // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
        await getUserManagementRowsApi()
            .then((data) => {
                // 이전 조회 요청의 응답은 반영하지 않음
                if (requestId !== requestIdRef.current) {
                    return;
                }

                setUsers(data);
            })
            .catch((error: unknown) => {
                if (requestId !== requestIdRef.current) {
                    return;
                }

                setUsers([]);

                console.error("사용자 목록 조회 오류:", error);

                alert(
                    error instanceof Error
                        ? error.message
                        : "사용자 목록 조회 중 오류가 발생했습니다."
                );
            })
            .finally(() => {
                if (requestId === requestIdRef.current) {
                    setLoading(false);
                }
            });

    }, [canRead]);

    async function loadUsers() {
        if (!canRead) return;
        setLoading(true);
        await fetchUsers();
    }

    /**
     * 페이지 최초 진입 및 조회 권한 변경 처리
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const userLookupInputs = [canRead] as const;
    const [previousUserLookup, setPreviousUserLookup] =
        useState<typeof userLookupInputs | null>(null);
    if (
        previousUserLookup === null ||
        previousUserLookup[0] !== canRead
    ) {
        setPreviousUserLookup(userLookupInputs);
        setUsers([]);
        setCurrentPage(1);
        setLoading(canRead);
    }
    /** 이전 목록 조회 응답이 반영되지 않도록 요청 번호를 갱신합니다. */
    const invalidateListRequest = useCallback(() => {
        requestIdRef.current++;
    }, []);

    useEffect(() => {
        invalidateListRequest();
        if (canRead && isWorkspaceActive) void fetchUsers();
        return invalidateListRequest;
    }, [canRead, isWorkspaceActive, fetchUsers, invalidateListRequest]);

    /**
     * 수정 권한 변경 시 팝업 접근 제어
     */
    if (isFormOpen && (!editingUser || !canEditUser(editingUser))) {
        setIsFormOpen(false);
        setEditingUser(null);
    }

    /**
     * 데이터 변경으로 현재 페이지가 범위를 벗어난 경우 보정
     */
    if (currentPage > Math.max(1, totalPages)) {
        setCurrentPage(Math.max(1, totalPages));
    }

    /**
     * 사용자 권한 관리 화면 이동
     *
     * - 사용자 권한 관리 메뉴 접근 권한 확인
     * - 사용자 권한 조회 권한 확인
     * - 선택한 사용자 ID를 Query Parameter로 전달
     *
     * @param targetUser - 권한 관리 대상 사용자
     */
    function handleManageRoles(targetUser: User) {

        // 사용자 권한 관리 화면 접근 권한 확인
        if (!canManageRoles) {
            return;
        }

        // 선택한 사용자 정보와 함께 권한 관리 화면 이동
        openTab({ pathname: "/user-roles", params: { userId: String(targetUser.user_id) } });
    }

    /**
     * 사용자 수정 팝업 열기
     *
     * @param targetUser - 수정할 사용자 정보
     */
    function handleEditUser(targetUser: User) {

        // 사용자 수정 권한 및 ADMIN 계정 보호 확인
        if (!canEditUser(targetUser)) {
            return;
        }

        setEditingUser(targetUser);
        setIsFormOpen(true);
    }

    /**
     * 사용자 정보 수정
     *
     * - 로그인 아이디 변경 불가
     * - 계정 활성화 여부만 수정
     *
     * @param isActive - 계정 활성화 여부
     */
    async function handleUpdateUser(
        isActive: boolean
    ) {

        if (!editingUser) return;

        // 사용자 수정 권한 및 ADMIN 계정 보호 확인
        if (!canEditUser(editingUser)) {
            alert("사용자 수정 권한이 없습니다.");
            return;
        }

        // 현재 로그인 사용자 확인
        if (currentUserId === null) {
            alert("로그인 사용자 정보를 확인할 수 없습니다.");
            return;
        }

        // 자신의 계정 비활성화 방지
        if (
            editingUser.user_id === currentUserId &&
            !isActive
        ) {
            alert("자신의 계정은 비활성화할 수 없습니다.");
            return;
        }

        try {
            await updateUserApi(
                editingUser.user_id,
                {
                    is_active: isActive,
                }
            );

            alert("사용자 정보가 수정되었습니다.");

            setIsFormOpen(false);
            setEditingUser(null);

            // 수정 후 사용자 목록 새로고침
            await loadUsers();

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
     * @param targetUser - 비활성화할 사용자 정보
     */
    async function handleDeactivateUser(
        targetUser: User
    ) {
        if (deactivatingRef.current) return;


        // 사용자 수정 권한 확인
        if (!canEditUser(targetUser)) {
            alert("사용자 수정 권한이 없습니다.");
            return;
        }

        // 자신의 계정 비활성화 방지
        if (targetUser.user_id === currentUserId) {
            alert("자신의 계정은 비활성화할 수 없습니다.");
            return;
        }

        // 대상 계정 비활성화 가능 여부 확인
        if (!canDeactivateUser(targetUser)) {
            return;
        }

        // 비활성화 확인
        const confirmed = window.confirm(
            `${targetUser.login_id} 계정을 비활성화하시겠습니까?`
        );

        if (!confirmed) return;

        deactivatingRef.current = true;
        setDeactivating(true);
        try {

            // 기존 사용자 수정 API 활용
            await updateUserApi(
                targetUser.user_id,
                {
                    is_active: false,
                }
            );

            alert("사용자 계정이 비활성화되었습니다.");

            // 비활성화 후 목록 새로고침
            await loadUsers();

        } catch (error) {

            console.error("사용자 비활성화 오류:", error);

            alert(
                error instanceof Error
                    ? error.message
                    : "사용자 비활성화 중 오류가 발생했습니다."
            );
        } finally {
            deactivatingRef.current = false;
            setDeactivating(false);
        }
    }

    return (
        <div className="management-page w-full">

            {/* 가입 계정 수정 팝업 */}
            {isFormOpen && editingUser && canEditUser(editingUser) && (
                <UserForm
                    key={editingUser.user_id}
                    user={editingUser}
                    canUpdate={canEditUser(editingUser)}
                    currentUserId={currentUserId}
                    onClose={() => {
                        setIsFormOpen(false);
                        setEditingUser(null);
                    }}
                    onUpdate={handleUpdateUser}
                />
            )}

            {/* 페이지 제목 */}
            <PageHeader
                title="사용자 관리"
                description="전체 사원의 회원가입 상태와 ERP 로그인 계정을 관리합니다."
            />

            {/* 사용자 검색 */}
            {canRead && (
                <UserSearch
                    registrationFilter={registrationFilter}
                    onRegistrationFilterChange={(value) => {
                        setRegistrationFilter(value);
                        setCurrentPage(1);
                    }}
                    onSearch={(keyword) => {
                        setSearchKeyword(keyword);
                        setCurrentPage(1);
                    }}
                />
            )}

            {/* 사용자 목록 */}
            <UserTable
                users={paginatedUsers}
                loading={canRead && loading}
                canUpdate={canRead && canUpdate}
                canManageRoles={canManageRoles}
                isAdmin={isAdmin}
                currentUserId={currentUserId}
                onEdit={handleEditUser}
                onDeactivate={handleDeactivateUser}
                onManageRoles={handleManageRoles}
            />

            {/* 전체 건수 및 페이지 이동 */}
            {canRead && (
                <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalCount={filteredUsers.length}
                    onPageChange={setCurrentPage}
                />
            )}
        </div>
    );
}
