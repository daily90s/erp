"use client";

import Button from "@/components/common/Button";
import PageHeader from "@/components/common/PageHeader";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import { useAuth } from "@/components/providers/AuthProvider";

import type { UserAccount } from "@/features/account-management/types";

import {
    getAdminUserAccountsApi,
    updateAdminUserAccountActivationApi,
    unlockAdminUserAccountApi,
    resetAdminUserPasswordApi,
} from "@/features/account-management/api";

import AccountSearch from "@/features/account-management/components/AccountSearch";

import type {
    AccountSearchCondition,
} from "@/features/account-management/components/AccountSearch";

import AccountTable from "@/features/account-management/components/AccountTable";

/**
 * 페이지당 표시할 계정 수
 */
const PAGE_SIZE = 10;

/**
 * 기본 검색 조건
 */
const DEFAULT_SEARCH_CONDITION: AccountSearchCondition = {
    keyword: "",
    status: "ALL",
    lockStatus: "ALL",
};

/**
 * 시스템 관리 - 계정 관리 페이지
 *
 * - 관리자 전용 계정 목록 조회
 * - 사번, 사원명, 로그인 아이디, 소속부서 검색
 * - 계정 활성 상태 필터링
 * - 계정 잠금 상태 필터링 및 잠금 해제
 * - 단일 계정 선택
 * - 계정 활성화 및 비활성화
 * - 사용자 비밀번호 초기화
 * - 자신의 계정 비활성화 및 비밀번호 초기화 제한
 * - ADMIN 계정 보호
 * - 페이지네이션
 */
export default function AccountManagementPage() {
    const { user } = useAuth();

    // 로그인 사용자나 시스템 관리 권한이 변경되면 기존 계정 조회 상태를 폐기한다.
    // 이전 사용자의 계정 정보 및 선택 상태를 새 사용자에게 전달하지 않는다.
    const scopeKey = JSON.stringify([
        user?.userId ?? null,
        user?.canAccessSystemManagement === true,
    ]);

    return <AccountManagementContent key={scopeKey} />;
}

/** 로그인 사용자 및 시스템 관리 권한 단위의 계정 관리 화면 */
function AccountManagementContent() {

    /**
     * 로그인 사용자 및 관리자 권한 확인
     */
    const { user, hasRole } = useAuth();

    const currentUserId = user?.userId ?? null;
    const isAdmin = hasRole("ADMIN");
    const canAccessSystemManagement = user?.canAccessSystemManagement === true;

    /**
     * 계정 목록 상태
     */
    const [users, setUsers] = useState<UserAccount[]>([]);

    /**
     * 계정 목록 조회 상태
     */
    const [loading, setLoading] = useState(true);

    /**
     * 계정 상태 변경 요청 진행 여부
     */
    const [processing, setProcessing] = useState(false);


    useWorkspaceTabStatus({ isDirty: false, isSaving: processing });

    /**
     * 목록 조회 오류 메시지
     */
    const [loadError, setLoadError] = useState("");

    /**
     * 중복 상태 변경 요청 방지
     *
     * State 반영 이전에 발생할 수 있는
     * 연속 클릭까지 방지하기 위해 Ref를 사용한다.
     */
    const processingRef = useRef(false);

    /**
     * 목록 조회 요청 식별자
     *
     * 이전 요청의 응답이 최신 요청보다 늦게 도착하여
     * 화면 데이터를 덮어쓰는 문제를 방지한다.
     */
    const requestIdRef = useRef(0);

    /**
     * 현재 선택된 사용자 ID
     */
    const [selectedUserId, setSelectedUserId] =
        useState<number | null>(null);

    /**
     * 현재 적용된 검색 조건
     */
    const [searchCondition, setSearchCondition] =
        useState<AccountSearchCondition>(
            DEFAULT_SEARCH_CONDITION
        );

    /**
     * 현재 페이지 번호
     */
    const [currentPage, setCurrentPage] = useState(1);

    /** 렌더링은 현재 시각 상태만 참조하며 실제 시각은 이벤트/응답에서 갱신한다. */
    const [now, setNow] = useState(() => Date.now());

    /**
     * 화면 입력 제한 여부
     */
    const disabled = loading || processing;

    /**
     * 관리자 계정 목록 조회
     */
    const fetchUsers = useCallback(async () => {

        const requestId = ++requestIdRef.current;

        // 접근 권한이 없는 경우 요청하지 않는다.
        if (!canAccessSystemManagement || !currentUserId) {
            return;
        }

        // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
        await getAdminUserAccountsApi()
            .then((data) => {
                /**
                 * 이전 요청의 응답은 반영하지 않는다.
                 */
                if (requestId !== requestIdRef.current) {
                    return;
                }

                setUsers(data);
                setNow(Date.now());
            })
            .catch((error: unknown) => {
                if (requestId !== requestIdRef.current) {
                    return;
                }

                /**
                 * 조회 실패 시 이전 계정 정보가
                 * 화면에 남아 있지 않도록 초기화한다.
                 */
                setUsers([]);
                setSelectedUserId(null);

                setLoadError(
                    error instanceof Error
                        ? error.message
                        : "계정 목록 조회에 실패했습니다."
                );
            })
            .finally(() => {
                if (requestId === requestIdRef.current) {
                    setLoading(false);
                }
            });

    }, [canAccessSystemManagement, currentUserId]);

    /**
     * 사용자가 다시 조회하거나 계정 변경을 완료한 경우에만
     * 기존 화면의 조회 진행 상태를 변경하고 서버 목록을 요청한다.
     */
    async function loadUsers() {
        if (!canAccessSystemManagement || !currentUserId) {
            return;
        }

        setLoading(true);
        setLoadError("");
        await fetchUsers();
    }

    /** 진행 중인 이전 조회의 결과 반영을 막는다. */
    const invalidateRequests = useCallback(() => {
        requestIdRef.current++;
    }, []);

    /**
     * 최초 조회는 이미 초기화된 화면 상태에서 시작한다.
     * 권한/사용자 변경 시 상위 key가 달라져 화면 상태가 자동 초기화된다.
     */
    useEffect(() => {
        void fetchUsers();
        return invalidateRequests;
    }, [fetchUsers, invalidateRequests]);

    /**
     * 검색 조건에 따른 계정 목록 필터링
     *
     * 시스템 관리 권한이 없는 경우에는
     * 기존 State에 데이터가 남아 있더라도 표시하지 않는다.
     */
    const filteredUsers = canAccessSystemManagement && currentUserId
        ? users.filter((account) => {

            const keyword =
                searchCondition.keyword.toLowerCase();

            /**
             * 계정 상태 검색
             */
            if (
                searchCondition.status === "ACTIVE" &&
                !account.is_active
            ) {
                return false;
            }

            if (
                searchCondition.status === "INACTIVE" &&
                account.is_active
            ) {
                return false;
            }

            /**
             * 현재 유효한 잠금 상태 검색
             *
             * 서버에서 조회한 잠금 상태를 기준으로 필터링한다.
             */
            if (
                searchCondition.lockStatus !== "ALL" &&
                account.account_lock_status !== searchCondition.lockStatus
            ) {
                return false;
            }

            /**
             * 검색어가 없는 경우
             * 계정 상태 및 잠금 상태 조건만 적용한다.
             */
            if (!keyword) {
                return true;
            }

            /**
             * 사번, 사원명, 로그인 아이디, 소속부서 검색
             */
            const employeeNumber =
                account.employees.employee_number;

            const employeeName =
                account.employees.employee_name;

            const loginId = account.login_id;

            const departmentName =
                account.employees.departments
                    ?.department_name ?? "";

            return (
                employeeNumber.toLowerCase().includes(keyword) ||
                employeeName.toLowerCase().includes(keyword) ||
                loginId.toLowerCase().includes(keyword) ||
                departmentName.toLowerCase().includes(keyword)
            );

        })
        : [];

    /**
     * 전체 검색 결과 건수 및 페이지 수
     */
    const totalCount = filteredUsers.length;

    const totalPages = Math.max(
        1,
        Math.ceil(totalCount / PAGE_SIZE)
    );

    /**
     * 검색 결과 변경으로 현재 페이지가
     * 전체 페이지 범위를 벗어나는 경우 보정한다.
     */
    const displayPage = Math.min(
        currentPage,
        totalPages
    );

    // 페이지 범위를 벗어난 경우 다음 렌더링 전 페이지와 선택 상태를 함께 보정한다.
    if (currentPage > totalPages) {
        setCurrentPage(totalPages);
        setSelectedUserId(null);
    }

    /**
     * 현재 페이지에 표시할 계정 목록
     */
    const startIndex =
        (displayPage - 1) * PAGE_SIZE;

    const paginatedUsers = filteredUsers.slice(
        startIndex,
        startIndex + PAGE_SIZE
    );

    /**
     * 현재 페이지에서 선택된 계정 조회
     *
     * 검색 조건이나 페이지 변경으로
     * 화면에서 사라진 계정은 관리 대상에서 제외한다.
     */
    const selectedUser =
        paginatedUsers.find(
            (account) =>
                account.user_id === selectedUserId
        ) ?? null;

    // 선택된 임시 잠금 계정의 만료 시각에 화면 상태를 갱신한다.
    const selectedLockExpiry =
        selectedUser?.account_lock_status === "TEMPORARY"
            ? selectedUser.lock_expire_dt
            : null;

    useEffect(() => {
        if (!selectedLockExpiry) {
            return;
        }

        const expiresAt = new Date(selectedLockExpiry).getTime();
        if (!Number.isFinite(expiresAt)) {
            return;
        }

        // 타이머 최대 지연을 넘지 않도록 나누어 예약한다.
        let timeout: ReturnType<typeof setTimeout>;
        function scheduleExpiryCheck() {
            const remaining = expiresAt - Date.now();
            timeout = setTimeout(() => {
                setNow(Date.now());
                if (Date.now() < expiresAt) {
                    scheduleExpiryCheck();
                }
            }, Math.min(Math.max(remaining, 0), 2_147_483_647));
        }
        scheduleExpiryCheck();

        return () => clearTimeout(timeout);
    }, [selectedLockExpiry]);

    /**
     * 자신의 계정 선택 여부
     */
    const isSelfSelected =
        selectedUser !== null &&
        selectedUser.user_id === currentUserId;

    /**
     * 계정 상태 변경 가능 여부
     *
     * 자신의 활성 계정은 비활성화할 수 없다.
     * 최종 권한 및 관리자 보호 정책은 서버에서 검증한다.
     */
    const canChangeActivation =
        canAccessSystemManagement &&
        !!currentUserId &&
        selectedUser !== null &&
        !disabled &&
        (isAdmin || selectedUser.is_protected_admin === false) &&
        !(isSelfSelected && selectedUser.is_active);

    /**
     * 계정 잠금 해제 가능 여부
     *
     * - 시스템 관리 권한 및 선택된 계정 필요
     * - ADMIN 보호 계정은 ADMIN만 해제 가능
     * - 활성 여부 및 자신의 계정 여부와 무관
     * - 현재 유효한 잠금 상태인 계정만 해제 가능
     *
     * 최종 잠금 상태 및 권한은 서버에서 다시 검증한다.
     */
    const canUnlockAccount =
        canAccessSystemManagement &&
        !!currentUserId &&
        selectedUser !== null &&
        !disabled &&
        (isAdmin || selectedUser.is_protected_admin === false) &&
        (
            selectedUser.account_lock_status === "PERMANENT" ||
            (
                selectedUser.account_lock_status === "TEMPORARY" &&
                selectedUser.lock_expire_dt !== null &&
                new Date(selectedUser.lock_expire_dt).getTime() > now
            )
        );

    /**
     * 사용자 비밀번호 초기화 가능 여부
     *
     * - 시스템 관리 접근 권한 필요
     * - 초기화 대상 계정 선택 필요
     * - 다른 계정 관리 작업 진행 중에는 처리 불가
     * - 자신의 계정은 초기화 불가
     * - ADMIN 보호 계정은 ADMIN만 초기화 가능
     * - 계정 활성 상태 및 잠금 상태와 독립적으로 처리
     *
     * 최종 인증 및 권한은 서버에서 다시 검증한다.
     */
    const canResetPassword =
        canAccessSystemManagement &&
        !!currentUserId &&
        selectedUser !== null &&
        !disabled &&
        !isSelfSelected &&
        (isAdmin || selectedUser.is_protected_admin === false);

    /**
     * 선택된 계정 상태에 따른 버튼 명칭
     */
    const activationButtonLabel =
        selectedUser && !selectedUser.is_active
            ? "계정 활성화"
            : "계정 비활성화";

    /**
     * 검색 조건 적용
     */
    function handleSearch(
        condition: AccountSearchCondition
    ) {

        if (disabled || !canAccessSystemManagement) {
            return;
        }

        setSearchCondition(condition);
        setCurrentPage(1);
        setSelectedUserId(null);
    }

    /**
     * 계정 선택
     *
     * 한 번에 하나의 계정만 선택할 수 있다.
     */
    function handleSelect(userId: number) {

        if (disabled || !canAccessSystemManagement) {
            return;
        }

        setNow(Date.now());
        setSelectedUserId(userId);
    }

    /**
     * 페이지 이동
     *
     * 페이지 이동 시 이전 계정 선택을 해제한다.
     */
    function handlePageChange(page: number) {

        if (
            disabled ||
            page < 1 ||
            page > totalPages ||
            page === displayPage
        ) {
            return;
        }

        setCurrentPage(page);
        setSelectedUserId(null);
    }

    /**
     * 계정 활성화 및 비활성화
     */
    async function handleChangeActivation() {

        if (
            !canChangeActivation ||
            !selectedUser ||
            processingRef.current
        ) {
            return;
        }

        /**
         * 현재 상태의 반대 값으로 변경한다.
         */
        const nextIsActive = !selectedUser.is_active;

        const actionName = nextIsActive
            ? "활성화"
            : "비활성화";

        /**
         * 계정 상태 변경 전 사용자 확인
         */
        const confirmed = window.confirm(
            `${selectedUser.employees.employee_name}님의 계정` +
            `(${selectedUser.login_id})을 ${actionName}하시겠습니까?`
        );

        if (!confirmed) {
            return;
        }

        processingRef.current = true;
        setProcessing(true);

        try {

            /**
             * 관리자 전용 계정 상태 변경 API 호출
             */
            await updateAdminUserAccountActivationApi(
                selectedUser.user_id,
                {
                    is_active: nextIsActive,
                }
            );

            /**
             * 처리 완료 후 선택 해제 및 목록 갱신
             */
            setSelectedUserId(null);

            await loadUsers();

            window.alert(
                `계정 ${actionName} 처리가 완료되었습니다.`
            );

        } catch (error) {

            window.alert(
                error instanceof Error
                    ? error.message
                    : `계정 ${actionName} 처리에 실패했습니다.`
            );

            /**
             * 다른 관리자의 동시 변경 등으로
             * 기존 목록과 서버 상태가 달라졌을 수 있으므로
             * 최신 계정 목록을 다시 조회한다.
             */
            setSelectedUserId(null);

            await loadUsers();

        } finally {

            processingRef.current = false;
            setProcessing(false);

        }

    }

    /**
     * 계정 잠금 해제
     *
     * 기존 활성 상태 변경과 동일한 중복 요청 방지 Ref를 사용한다.
     * 성공 및 실패 후 최신 목록을 조회하여 서버 상태를 반영한다.
     */
    async function handleUnlockAccount() {

        if (
            !canUnlockAccount ||
            !selectedUser ||
            processingRef.current ||
            (
                selectedUser.account_lock_status === "TEMPORARY" &&
                (
                    selectedUser.lock_expire_dt === null ||
                    new Date(selectedUser.lock_expire_dt).getTime() <= Date.now()
                )
            )
        ) {
            return;
        }

        const confirmed = window.confirm(
            `${selectedUser.employees.employee_name}님의 계정` +
            `(${selectedUser.login_id}) 잠금을 해제하시겠습니까?`
        );

        if (!confirmed) {
            return;
        }

        processingRef.current = true;
        setProcessing(true);

        try {

            await unlockAdminUserAccountApi(selectedUser.user_id);

            setSelectedUserId(null);
            await loadUsers();

            window.alert("계정 잠금이 해제되었습니다.");

        } catch (error) {

            window.alert(
                error instanceof Error
                    ? error.message
                    : "계정 잠금 해제에 실패했습니다."
            );

            setSelectedUserId(null);
            await loadUsers();

        } finally {

            processingRef.current = false;
            setProcessing(false);

        }
    }

    /**
     * 사용자 비밀번호 초기화
     *
     * - 초기화 대상 사용자 확인
     * - 초기화 전 사용자 확인
     * - 기존 중복 요청 방지 Ref 사용
     * - 처리 중 화면 입력 및 탭 종료 제한
     * - 초기화 성공 및 실패 후 최신 계정 목록 조회
     */
    async function handleResetPassword() {

        if (
            !canResetPassword ||
            !selectedUser ||
            processingRef.current
        ) {
            return;
        }

        /**
         * 비밀번호 초기화 전 사용자 확인
         */
        const confirmed = window.confirm(
            `${selectedUser.employees.employee_name}님의 계정` +
            `(${selectedUser.login_id}) 비밀번호를 초기화하시겠습니까?\n\n` +
            "비밀번호는 최초 로그인 비밀번호로 초기화됩니다.\n" +
            "기존 로그인 세션은 종료되며,\n" +
            "다음 로그인 시 비밀번호를 변경해야 합니다."
        );

        if (!confirmed) {
            return;
        }

        /**
         * 중복 요청 방지 및 화면 입력 제한
         */
        processingRef.current = true;
        setProcessing(true);

        try {

            /**
             * 사용자 비밀번호 초기화 API 호출
             */
            await resetAdminUserPasswordApi(
                selectedUser.user_id
            );

            /**
             * 처리 완료 후 선택 해제 및 목록 갱신
             */
            setSelectedUserId(null);

            await loadUsers();

            window.alert(
                "비밀번호가 초기화되었습니다.\n" +
                "다음 로그인 시 비밀번호를 변경해야 합니다."
            );

        } catch (error) {

            window.alert(
                error instanceof Error
                    ? error.message
                    : "비밀번호 초기화에 실패했습니다."
            );

            /**
             * 최신 계정 상태 확인
             */
            setSelectedUserId(null);

            await loadUsers();

        } finally {

            processingRef.current = false;
            setProcessing(false);

        }
    }

    /**
     * 페이지 번호 표시 범위
     *
     * 현재 페이지를 기준으로 최대 5개 표시한다.
     */
    const firstPage = Math.max(
        1,
        Math.min(
            displayPage - 2,
            totalPages - 4
        )
    );

    const lastPage = Math.min(
        totalPages,
        firstPage + 4
    );

    const pageNumbers = Array.from(
        {
            length: lastPage - firstPage + 1,
        },
        (_, index) => firstPage + index
    );

    /**
     * 시스템 관리 권한이 없는 경우 접근 제한 화면 표시
     *
     * API에서도 관리자 권한을 별도로 검증하므로
     * 화면 접근 제한만으로 보안을 처리하지 않는다.
     */
    if (!canAccessSystemManagement || !currentUserId) {

        return (
            <div className="flex w-full flex-col gap-6">

                <PageHeader title="계정 관리" />

                <div className="
                    rounded-lg border border-slate-200
                    bg-white px-6 py-16 text-center
                ">
                    <p className="font-medium text-slate-700">
                        접근 권한이 없습니다.
                    </p>

                    <p className="mt-2 text-sm text-slate-500">
                        시스템 관리 권한이 필요한 메뉴입니다.
                    </p>
                </div>

            </div>
        );
    }

    return (
        <div className="flex w-full flex-col gap-6">

            {/* 페이지 제목 및 설명 */}
            <PageHeader title="계정 관리" description="사용자 계정의 상태를 조회하고 관리합니다." />

            {/* 계정 검색 영역 */}
            <AccountSearch
                onSearch={handleSearch}
                disabled={disabled}
            />

            {/* 계정 목록 영역 */}
            <section className="
                overflow-hidden rounded-lg
                border border-slate-200 bg-white
            ">

                {/* 목록 제목 및 관리 버튼 */}
                <div className="
                    flex items-center justify-between
                    gap-4 px-5 py-4
                ">

                    {/* 목록 제목 및 조회 건수 */}
                    <div className="flex items-center gap-3">

                        <h2 className="
                            text-base font-semibold text-slate-900
                        ">
                            계정 목록
                        </h2>

                        <span className="text-sm text-slate-500">
                            총{" "}
                            <span className="font-semibold text-blue-600">
                                {totalCount.toLocaleString()}
                            </span>
                            건
                        </span>

                    </div>

                    {/* 관리자 계정 관리 버튼 */}
                    <div className="flex shrink-0 items-center gap-2">

                        {/* 계정 활성화 및 비활성화 */}
                        <Button
                            type="button"
                            onClick={handleChangeActivation}
                            disabled={!canChangeActivation}
                            title={
                                isSelfSelected
                                    ? "자신의 계정은 비활성화할 수 없습니다."
                                    : undefined
                            }
                            variant={selectedUser && !selectedUser.is_active ? "primary" : "danger-solid"}
                        >
                            {activationButtonLabel}
                        </Button>

                        {/* 사용자 비밀번호 초기화 */}
                        <Button
                            type="button"
                            onClick={handleResetPassword}
                            disabled={!canResetPassword}
                            title={
                                isSelfSelected
                                    ? "자신의 계정은 비밀번호를 초기화할 수 없습니다."
                                    : selectedUser?.is_protected_admin && !isAdmin
                                        ? "관리자 계정의 비밀번호는 관리자만 초기화할 수 있습니다."
                                        : undefined
                            }
                            variant="secondary"
                        >
                            비밀번호 초기화
                        </Button>

                        {/* 계정 잠금 해제 */}
                        <Button
                            type="button"
                            onClick={handleUnlockAccount}
                            disabled={!canUnlockAccount}
                            variant="secondary"
                        >
                            잠금 해제
                        </Button>

                    </div>

                </div>

                {/* 계정 목록 조회 오류 */}
                {loadError && (

                    <div
                        role="alert"
                        className="
                            flex items-center justify-between
                            gap-4 border-t border-red-100
                            bg-red-50 px-5 py-3
                            text-sm text-red-700
                        "
                    >
                        <span>{loadError}</span>

                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => void loadUsers()}
                            className="
                                shrink-0 font-medium underline
                                disabled:cursor-not-allowed
                                disabled:opacity-50
                            "
                        >
                            다시 조회
                        </button>
                    </div>

                )}

                {/* 계정 목록 테이블 */}
                <AccountTable
                    users={paginatedUsers}
                    loading={loading}
                    disabled={disabled}
                    selectedUserId={selectedUserId}
                    onSelect={handleSelect}
                />

                {/* 페이지네이션 */}
                <div className="
                    flex items-center justify-between
                    gap-4 px-5 py-4
                ">

                    {/* 현재 표시 범위 */}
                    <div className="text-sm text-slate-500">

                        전체 {totalCount.toLocaleString()}건 중{" "}

                        {totalCount === 0
                            ? 0
                            : startIndex + 1
                        }

                        {" - "}

                        {Math.min(
                            startIndex + PAGE_SIZE,
                            totalCount
                        )}

                        건 표시

                    </div>

                    {/* 페이지 이동 버튼 */}
                    <nav
                        aria-label="계정 목록 페이지 이동"
                        className="flex items-center gap-1"
                    >

                        {/* 첫 페이지 */}
                        <button
                            type="button"
                            onClick={() => handlePageChange(1)}
                            disabled={disabled || displayPage === 1}
                            aria-label="첫 페이지"
                            className="
                                h-9 min-w-9 rounded-md
                                border border-slate-200
                                px-2 text-sm text-slate-600
                                hover:bg-slate-50
                                disabled:cursor-not-allowed
                                disabled:opacity-40
                            "
                        >
                            «
                        </button>

                        {/* 이전 페이지 */}
                        <button
                            type="button"
                            onClick={() =>
                                handlePageChange(displayPage - 1)
                            }
                            disabled={disabled || displayPage === 1}
                            aria-label="이전 페이지"
                            className="
                                h-9 min-w-9 rounded-md
                                border border-slate-200
                                px-2 text-sm text-slate-600
                                hover:bg-slate-50
                                disabled:cursor-not-allowed
                                disabled:opacity-40
                            "
                        >
                            ‹
                        </button>

                        {/* 페이지 번호 */}
                        {pageNumbers.map((page) => (

                            <button
                                key={page}
                                type="button"
                                onClick={() => handlePageChange(page)}
                                disabled={disabled}
                                aria-current={
                                    page === displayPage
                                        ? "page"
                                        : undefined
                                }
                                className={`
                                    h-9 min-w-9 rounded-md
                                    border px-2 text-sm
                                    font-medium transition-colors
                                    disabled:cursor-not-allowed

                                    ${page === displayPage
                                    ? "border-blue-600 bg-blue-600 text-white"
                                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                }
                                `}
                            >
                                {page}
                            </button>

                        ))}

                        {/* 다음 페이지 */}
                        <button
                            type="button"
                            onClick={() =>
                                handlePageChange(displayPage + 1)
                            }
                            disabled={
                                disabled ||
                                displayPage === totalPages
                            }
                            aria-label="다음 페이지"
                            className="
                                h-9 min-w-9 rounded-md
                                border border-slate-200
                                px-2 text-sm text-slate-600
                                hover:bg-slate-50
                                disabled:cursor-not-allowed
                                disabled:opacity-40
                            "
                        >
                            ›
                        </button>

                        {/* 마지막 페이지 */}
                        <button
                            type="button"
                            onClick={() =>
                                handlePageChange(totalPages)
                            }
                            disabled={
                                disabled ||
                                displayPage === totalPages
                            }
                            aria-label="마지막 페이지"
                            className="
                                h-9 min-w-9 rounded-md
                                border border-slate-200
                                px-2 text-sm text-slate-600
                                hover:bg-slate-50
                                disabled:cursor-not-allowed
                                disabled:opacity-40
                            "
                        >
                            »
                        </button>

                    </nav>

                </div>

            </section>

        </div>
    );
}
