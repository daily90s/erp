"use client";

import Button from "@/components/common/Button";
import PageHeader from "@/components/common/PageHeader";

import {
    useEffect,
    useMemo,
    useState,
} from "react";

import {
    Search,
    Save,
    RotateCcw,
} from "lucide-react";

import { useAuth } from "@/components/providers/AuthProvider";

import PermissionConfigurationPanel
    from "@/features/permissions/configuration/components/PermissionConfigurationPanel";

import {
    fetchPermissionConfigurationUsers,
    fetchUserPermissionConfiguration,
    updateUserPermissionConfiguration,
} from "@/features/permissions/configuration/api";

import type {
    PermissionUserItem,
    UserPermissionConfiguration,
    PermissionConfigurationChange,
} from "@/features/permissions/configuration/types";

import {
    useWorkspaceTabStatus,
} from "@/features/workspace/hooks/useWorkspaceTabStatus";

/**
 * 사용자별 예외 권한 설정 페이지
 */
export default function UserPermissionsPage() {

    /**
     * 로그인 사용자의 상세 기능 권한
     */
    const {
        hasPermission,
        loading: authLoading,
    } = useAuth();

    const canRead = hasPermission(
        "SYS_PERMISSION_OVERRIDE_READ"
    );

    const canUpdate =
        canRead &&
        hasPermission(
            "SYS_PERMISSION_OVERRIDE_UPDATE"
        );

    /**
     * 사용자 목록 및 검색어
     */
    const [users, setUsers] =
        useState<PermissionUserItem[]>([]);

    const [keyword, setKeyword] =
        useState("");

    /**
     * 선택한 사용자 및 메뉴
     */
    const [selectedUserId, setSelectedUserId] =
        useState<number | null>(null);

    const [selectedMenuId, setSelectedMenuId] =
        useState<number | null>(null);

    /**
     * 서버에서 조회한 원본 권한 설정 정보
     */
    const [configuration, setConfiguration] =
        useState<UserPermissionConfiguration | null>(
            null
        );

    /**
     * 사용자별 예외 권한 ON/OFF 상태
     *
     * 저장하기 전까지 화면 상태로만 관리합니다.
     */
    const [overrideEnabled, setOverrideEnabled] =
        useState(false);

    /**
     * 화면에서 변경한 상세 기능 권한
     */
    const [changes, setChanges] =
        useState<Record<number, boolean>>({});

    /**
     * 화면 상태
     */
    const [listLoading, setListLoading] =
        useState(true);

    const [detailLoading, setDetailLoading] =
        useState(false);

    const [saving, setSaving] =
        useState(false);

    const [error, setError] =
        useState("");

    const [message, setMessage] =
        useState("");

    const [reloadKey, setReloadKey] =
        useState(0);

    /**
     * 변경된 상세 기능 권한 개수
     */
    const changedCount =
        Object.keys(changes).length;

    /**
     * 예외 권한 ON/OFF 상태 변경 여부
     */
    const overrideStateChanged =
        configuration !== null &&
        configuration.overrideEnabled !== overrideEnabled;

    /**
     * 저장할 변경사항 존재 여부
     */
    const hasChanges =
        configuration !== null &&
        (
            overrideStateChanged ||
            (overrideEnabled && changedCount > 0)
        );

    /**
     * 업무 탭 작업 상태 연동
     */
    useWorkspaceTabStatus({
        isDirty: hasChanges,
        isSaving: saving,
    });

    /**
     * 사용자 목록 조회
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const listLookupInputs = [authLoading, canRead] as const;
    const [previousListLookup, setPreviousListLookup] =
        useState<typeof listLookupInputs | null>(null);
    if (
        previousListLookup === null ||
        previousListLookup[0] !== authLoading ||
        previousListLookup[1] !== canRead
    ) {
        setPreviousListLookup(listLookupInputs);
        if (!authLoading) {
            setListLoading(canRead);
            if (!canRead) {
                setUsers([]);
            }
        }
    }

    useEffect(() => {

        if (authLoading) {
            return;
        }

        if (!canRead) {
            return;
        }

        const controller =
            new AbortController();

        async function loadUsers() {


            try {

                const data =
                    await fetchPermissionConfigurationUsers(
                        controller.signal
                    );

                if (!controller.signal.aborted) {

                    setUsers(data);
                }

            } catch (error) {

                if (controller.signal.aborted) {
                    return;
                }

                setError(
                    error instanceof Error
                        ? error.message
                        : "사용자 목록 조회에 실패했습니다."
                );

            } finally {

                if (!controller.signal.aborted) {

                    setListLoading(false);
                }
            }
        }

        void loadUsers();

        return () => {
            controller.abort();
        };

    }, [
        authLoading,
        canRead,
    ]);

    /**
     * 선택한 사용자의 예외 권한 설정 조회
     *
     * 사용자 변경 시 이전 요청을 취소합니다.
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const detailLookupInputs = [selectedUserId, reloadKey, authLoading, canRead] as const;
    const [previousDetailLookup, setPreviousDetailLookup] =
        useState<typeof detailLookupInputs | null>(null);
    if (
        previousDetailLookup === null ||
        previousDetailLookup[0] !== selectedUserId ||
        previousDetailLookup[1] !== reloadKey ||
        previousDetailLookup[2] !== authLoading ||
        previousDetailLookup[3] !== canRead
    ) {
        setPreviousDetailLookup(detailLookupInputs);
        setDetailLoading(!authLoading && canRead && selectedUserId !== null);
        setConfiguration(null);
        setSelectedMenuId(null);
        setChanges({});
        setOverrideEnabled(false);
        if (!authLoading && canRead && selectedUserId !== null) {
            setError("");
        }
    }

    useEffect(() => {

        if (
            authLoading ||
            !canRead ||
            selectedUserId === null
        ) {
            return;
        }

        const userId = selectedUserId;

        const controller =
            new AbortController();

        async function loadConfiguration() {

            try {

                const data =
                    await fetchUserPermissionConfiguration(
                        userId,
                        controller.signal
                    );

                if (!controller.signal.aborted) {

                    setConfiguration(data);

                    setOverrideEnabled(
                        data.overrideEnabled
                    );
                }

            } catch (error) {

                if (controller.signal.aborted) {
                    return;
                }

                setError(
                    error instanceof Error
                        ? error.message
                        : "사용자별 예외 권한 조회에 실패했습니다."
                );

            } finally {

                if (!controller.signal.aborted) {

                    setDetailLoading(false);
                }
            }
        }

        void loadConfiguration();

        return () => {
            controller.abort();
        };

    }, [
        selectedUserId,
        reloadKey,
        authLoading,
        canRead,
    ]);

    /**
     * 사용자 검색
     *
     * - 사번
     * - 사원명
     * - 로그인 아이디
     * - 소속부서
     */
    const filteredUsers = useMemo(() => {

        const normalizedKeyword =
            keyword.trim().toLowerCase();

        if (!normalizedKeyword) {
            return users;
        }

        return users.filter((user) =>

            user.employeeNumber
                .toLowerCase()
                .includes(normalizedKeyword) ||

            user.employeeName
                .toLowerCase()
                .includes(normalizedKeyword) ||

            user.loginId
                .toLowerCase()
                .includes(normalizedKeyword) ||

            (user.departmentName ?? "")
                .toLowerCase()
                .includes(normalizedKeyword)
        );

    }, [
        users,
        keyword,
    ]);

    /**
     * 선택한 사용자 정보
     */
    const selectedUser =
        configuration?.user ??

        users.find(
            (user) =>
                user.userId === selectedUserId
        ) ??

        null;

    /**
     * 화면 표시용 상세 기능 권한
     *
     * [ON]
     * 역할 기본 권한 + 기존 예외 권한 +
     * 화면에서 변경한 권한을 표시합니다.
     *
     * [OFF]
     * 역할 기본 권한만 표시합니다.
     */
    const displayPermissions = useMemo(() => {

        if (
            !configuration ||
            configuration.user.userId !== selectedUserId
        ) {
            return [];
        }

        return configuration.permissions.map(
            (permission) => ({

                ...permission,

                isAllowed:
                    overrideEnabled

                        ? (
                            changes[permission.permissionId] ??
                            permission.isAllowed
                        )

                        : permission.defaultAllowed,
            })
        );

    }, [
        configuration,
        selectedUserId,
        overrideEnabled,
        changes,
    ]);

    /**
     * 허용된 전체 상세 기능 권한 개수
     */
    const allowedCount =
        displayPermissions.filter(
            (permission) =>
                permission.isAllowed
        ).length;

    /**
     * 역할 기본 권한과 다른 상세 권한 개수
     */
    const exceptionCount =
        overrideEnabled

            ? displayPermissions.filter(
                (permission) =>
                    permission.isAllowed !==
                    permission.defaultAllowed
            ).length

            : 0;

    /**
     * 사용자 선택
     *
     * 저장하지 않은 변경사항이 존재하면
     * 사용자 확인 후 선택을 변경합니다.
     */
    function handleSelectUser(
        userId: number
    ): void {

        if (
            authLoading ||
            !canRead ||
            saving ||
            userId === selectedUserId
        ) {
            return;
        }

        if (hasChanges) {

            const confirmed = window.confirm(
                "저장하지 않은 변경사항이 있습니다. 다른 사용자를 선택하시겠습니까?"
            );

            if (!confirmed) {
                return;
            }
        }

        setError("");

        setMessage("");

        setChanges({});

        setConfiguration(null);

        setOverrideEnabled(false);

        setSelectedMenuId(null);

        setDetailLoading(true);

        setSelectedUserId(userId);
    }

    /**
     * 사용자별 예외 권한 ON/OFF 변경
     *
     * 토글 변경만으로 DB를 수정하지 않습니다.
     *
     * OFF 상태에서는 역할 기본 권한을 표시하고
     * 상세 기능 권한 체크박스를 비활성화합니다.
     *
     * 저장하지 않고 다시 ON으로 변경하면
     * 기존 예외 권한과 화면 변경사항을 복원합니다.
     */
    function handleOverrideToggle(): void {

        if (
            authLoading ||
            !canUpdate ||
            !configuration ||
            saving ||
            detailLoading
        ) {
            return;
        }

        setError("");

        setMessage("");

        setOverrideEnabled(
            (previous) => !previous
        );
    }

    /**
     * 상세 기능 권한 변경
     *
     * 사용자별 예외 권한에서는
     * 역할에서 상속받은 기능 권한도
     * 개별 사용자 기준으로 허용 또는 차단할 수 있습니다.
     */
    function handlePermissionChange(
        permissionId: number,
        isAllowed: boolean
    ): void {

        if (
            authLoading ||
            !canUpdate ||
            !configuration ||
            !overrideEnabled ||
            saving ||
            detailLoading
        ) {
            return;
        }

        const permission =
            configuration.permissions.find(
                (item) =>
                    item.permissionId === permissionId
            );

        if (!permission) {
            return;
        }

        setError("");

        setMessage("");

        setChanges((previous) => {

            const next = {
                ...previous,
            };

            /**
             * 서버에서 조회한 기존 적용 권한과
             * 동일한 경우 변경 목록에서 제거합니다.
             *
             * 역할 기본 권한과 동일한지 여부는
             * 서버 저장 과정에서 판단합니다.
             */
            if (
                permission.isAllowed === isAllowed
            ) {

                delete next[permissionId];

            } else {

                next[permissionId] =
                    isAllowed;
            }

            return next;
        });
    }

    /**
     * 변경사항 취소
     *
     * 최초 조회한 ON/OFF 상태 및
     * 기존 예외 권한으로 복원합니다.
     *
     * DB에는 변경사항을 반영하지 않습니다.
     */
    function handleCancel(): void {

        if (
            !configuration ||
            !hasChanges ||
            saving
        ) {
            return;
        }

        const confirmed = window.confirm(
            "변경한 사용자별 예외 권한을 취소하시겠습니까?"
        );

        if (!confirmed) {
            return;
        }

        setOverrideEnabled(
            configuration.overrideEnabled
        );

        setChanges({});

        setError("");

        setMessage("");
    }

    /**
     * 사용자별 예외 권한 저장
     */
    async function handleSave(): Promise<void> {

        if (
            authLoading ||
            !canUpdate ||
            selectedUserId === null ||
            !configuration ||
            configuration.user.userId !== selectedUserId ||
            !hasChanges ||
            saving ||
            detailLoading
        ) {
            return;
        }

        /**
         * OFF 상태 저장 시
         * 모든 사용자별 예외 권한 삭제 확인
         */
        if (!overrideEnabled) {

            const confirmed = window.confirm(
                "해당 사용자에게 설정된 모든 예외 권한이 삭제됩니다. 저장 후에는 부여된 역할의 기본 권한이 적용됩니다. 계속 진행하시겠습니까?"
            );

            if (!confirmed) {
                return;
            }

        } else {

            const confirmed = window.confirm(
                "변경한 사용자별 예외 권한을 저장하시겠습니까?"
            );

            if (!confirmed) {
                return;
            }
        }

        const userId = selectedUserId;

        /**
         * 서버 전달용 변경 권한 목록 구성
         *
         * ON:
         * 변경된 상세 기능 권한만 전달합니다.
         *
         * OFF:
         * 변경 목록은 전달하지 않습니다.
         * 서버에서 해당 사용자의 예외 권한을
         * 모두 삭제합니다.
         */
        const permissionChanges:
            PermissionConfigurationChange[] =

            overrideEnabled

                ? Object.entries(changes).map(
                    ([permissionId, isAllowed]) => ({

                        permissionId:
                            Number(permissionId),

                        isAllowed,
                    })
                )

                : [];

        setSaving(true);

        setError("");

        setMessage("");

        try {

            /**
             * 사용자별 예외 권한 저장 API 호출
             */
            const result =
                await updateUserPermissionConfiguration(
                    userId,
                    {
                        overrideEnabled,

                        changes:
                        permissionChanges,
                    }
                );

            /**
             * 저장 완료 후 변경사항 초기화
             */
            setChanges({});

            /**
             * 서버에서 반환한 실제 예외 권한 상태 적용
             *
             * ON 상태로 저장했더라도
             * 역할 기본 권한과 다른 권한이 없다면
             * OFF 상태로 반환됩니다.
             */
            setOverrideEnabled(
                result.overrideEnabled
            );

            /**
             * 사용자 목록의 예외 권한 상태 갱신
             */
            setUsers((previous) =>

                previous.map((user) =>

                    user.userId === userId

                        ? {
                            ...user,

                            overrideEnabled:
                            result.overrideEnabled,
                        }

                        : user
                )
            );

            /**
             * 저장 결과 메시지
             */
            if (result.changedCount === 0) {

                setMessage(
                    "변경된 예외 권한이 없습니다."
                );

            } else if (!result.overrideEnabled) {

                setMessage(
                    "예외 권한이 해제되었습니다. 역할 기본 권한이 적용됩니다."
                );

            } else {

                setMessage(
                    "사용자별 예외 권한이 저장되었습니다."
                );
            }

            /**
             * 저장 이후 서버 기준 권한 재조회
             */
            try {

                const refreshed =
                    await fetchUserPermissionConfiguration(
                        userId
                    );

                setConfiguration(refreshed);

                setOverrideEnabled(
                    refreshed.overrideEnabled
                );

                setUsers((previous) =>

                    previous.map((user) =>

                        user.userId === userId

                            ? {
                                ...user,

                                overrideEnabled:
                                refreshed.overrideEnabled,
                            }

                            : user
                    )
                );

            } catch {

                /**
                 * 저장은 완료되었지만
                 * 상세 권한 재조회에 실패한 경우
                 */
                setConfiguration(null);

                setError(
                    "저장은 완료되었으나 권한 재조회에 실패했습니다. 다시 조회해 주세요."
                );
            }

        } catch (error) {

            setError(
                error instanceof Error
                    ? error.message
                    : "사용자별 예외 권한 저장에 실패했습니다."
            );

        } finally {

            setSaving(false);
        }
    }

    /**
     * 선택한 사용자 상세 권한 다시 조회
     */
    function handleReload(): void {

        if (
            authLoading ||
            !canRead ||
            selectedUserId === null ||
            saving ||
            detailLoading
        ) {
            return;
        }

        if (
            hasChanges &&
            !window.confirm(
                "저장하지 않은 변경사항이 있습니다. 다시 조회하시겠습니까?"
            )
        ) {
            return;
        }

        setMessage("");

        setReloadKey(
            (previous) => previous + 1
        );
    }

    /**
     * 인증 정보 조회 중
     */
    if (authLoading) {

        return (

            <div
                className="
                    py-16
                    text-center
                    text-sm
                    text-slate-500
                "
            >
                사용자 권한을 확인하는 중입니다.
            </div>
        );
    }

    /**
     * 예외 권한 조회 권한 확인
     */
    if (!canRead) {

        return (

            <div
                className="
                    py-16
                    text-center
                    text-sm
                    text-slate-500
                "
            >
                예외 권한 조회 권한이 없습니다.
            </div>
        );
    }

    return (

        <div className="space-y-5">

            {/* 페이지 제목 및 작업 버튼 */}
            <PageHeader
                title="사용자별 예외 권한 설정"
                description="사용자에게 부여된 역할의 기본 권한을 기준으로 개별 예외 권한을 설정합니다."
                actions={
                    <div
                        className="
                            flex items-center gap-2
                        "
                    >

                        {/* 변경사항 안내 */}
                        {hasChanges && (

                            <span
                                className="
                                    mr-2 text-sm
                                    text-blue-600
                                "
                            >

                                {overrideEnabled

                                    ? `변경사항 ${
                                        changedCount +
                                        (overrideStateChanged ? 1 : 0)
                                    }건`

                                    : "예외 권한 해제 예정"
                                }

                            </span>

                        )}

                        {/* 취소 버튼 */}
                        <Button
                            type="button"
                            onClick={handleCancel}
                            disabled={
                                !hasChanges ||
                                saving ||
                                detailLoading
                            }
                            variant="secondary" className="gap-2"
                        >

                            <RotateCcw size={16} />

                            취소

                        </Button>

                        {/* 저장 버튼 */}
                        <Button
                            type="button"
                            onClick={() => {
                                void handleSave();
                            }}
                            disabled={
                                authLoading ||
                                !canUpdate ||
                                !hasChanges ||
                                !configuration ||
                                saving ||
                                detailLoading
                            }
                            variant="primary" className="gap-2"
                        >

                            <Save size={16} />

                            {saving
                                ? "저장 중..."
                                : "저장"
                            }

                        </Button>

                    </div>
                }
            />

            {/* 오류 메시지 */}
            {error && (

                <div
                    role="alert"
                    className="
                        flex items-center
                        justify-between
                        rounded-md
                        border border-red-200
                        bg-red-50
                        px-4 py-3
                        text-sm text-red-700
                    "
                >

                    <span>
                        {error}
                    </span>

                    {selectedUserId !== null && (

                        <button
                            type="button"
                            onClick={handleReload}
                            disabled={
                                saving ||
                                detailLoading
                            }
                            className="
                                ml-4 shrink-0
                                font-medium underline
                                disabled:opacity-50
                            "
                        >
                            다시 조회
                        </button>

                    )}

                </div>

            )}

            {/* 저장 성공 메시지 */}
            {message && (

                <div
                    role="status"
                    className="
                        rounded-md
                        border border-green-200
                        bg-green-50
                        px-4 py-3
                        text-sm text-green-700
                    "
                >
                    {message}
                </div>

            )}

            {/* 상단: 사용자 목록 및 선택 사용자 정보 */}
            <section
                className="
                    grid grid-cols-2
                    overflow-hidden
                    rounded-lg
                    border border-slate-200
                    bg-white
                "
            >

                {/* 좌측: 사용자 목록 */}
                <div
                    className="
                        min-w-0
                        border-r border-slate-200
                    "
                >

                    {/* 사용자 목록 헤더 */}
                    <div
                        className="
                            flex h-14 items-center
                            justify-between
                            border-b border-slate-200
                            px-5
                        "
                    >

                        <h2
                            className="
                                text-base font-semibold
                                text-slate-800
                            "
                        >
                            사용자 목록
                        </h2>

                        <span
                            className="
                                text-sm
                                text-slate-500
                            "
                        >
                            {filteredUsers.length}건
                        </span>

                    </div>

                    {/* 사용자 검색 */}
                    <div
                        className="
                            border-b border-slate-100
                            p-4
                        "
                    >

                        <div className="relative">

                            <Search
                                size={17}
                                className="
                                    absolute left-3
                                    top-1/2
                                    -translate-y-1/2
                                    text-slate-400
                                "
                            />

                            <input
                                type="text"
                                value={keyword}
                                onChange={(event) =>
                                    setKeyword(
                                        event.target.value
                                    )
                                }
                                placeholder="사번, 사원명, 로그인 아이디, 소속부서 검색"
                                aria-label="사용자 검색"
                                className="
                                    h-10 w-full
                                    rounded-md
                                    border border-slate-300
                                    pl-9 pr-3
                                    text-sm
                                    outline-none
                                    focus:border-blue-500
                                    focus:ring-1
                                    focus:ring-blue-500
                                "
                            />

                        </div>

                    </div>

                    {/* 사용자 목록 테이블 */}
                    <div
                        className="
                            h-[280px]
                            overflow-y-auto
                        "
                    >

                        <table
                            className="
                                w-full
                                border-collapse
                                text-sm
                            "
                        >

                            <thead
                                className="
                                    sticky top-0
                                    bg-slate-50
                                    text-slate-600
                                "
                            >

                            <tr>

                                <th
                                    className="
                                        border-b
                                        border-slate-200
                                        px-4 py-3
                                        text-left
                                        font-medium
                                    "
                                >
                                    사번
                                </th>

                                <th
                                    className="
                                        border-b
                                        border-slate-200
                                        px-4 py-3
                                        text-left
                                        font-medium
                                    "
                                >
                                    사원명
                                </th>

                                <th
                                    className="
                                        border-b
                                        border-slate-200
                                        px-4 py-3
                                        text-left
                                        font-medium
                                    "
                                >
                                    로그인 아이디
                                </th>

                                <th
                                    className="
                                        border-b
                                        border-slate-200
                                        px-4 py-3
                                        text-left
                                        font-medium
                                    "
                                >
                                    소속부서
                                </th>

                                <th
                                    className="
                                        border-b
                                        border-slate-200
                                        px-4 py-3
                                        text-center
                                        font-medium
                                    "
                                >
                                    예외 권한
                                </th>

                            </tr>

                            </thead>

                            <tbody>

                            {listLoading ? (

                                <tr>

                                    <td
                                        colSpan={5}
                                        className="
                                            py-16
                                            text-center
                                            text-slate-500
                                        "
                                    >
                                        사용자 목록을 불러오는 중입니다.
                                    </td>

                                </tr>

                            ) : filteredUsers.length === 0 ? (

                                <tr>

                                    <td
                                        colSpan={5}
                                        className="
                                            py-16
                                            text-center
                                            text-slate-500
                                        "
                                    >

                                        {keyword.trim()
                                            ? "검색 결과가 없습니다."
                                            : "설정 가능한 사용자가 없습니다."
                                        }

                                    </td>

                                </tr>

                            ) : (

                                filteredUsers.map((user) => (

                                    <tr
                                        key={user.userId}
                                        className={`
                                            border-b
                                            border-slate-100
                                            ${
                                            selectedUserId === user.userId

                                                ? "bg-blue-50 text-blue-700"

                                                : "text-slate-700 hover:bg-slate-50"
                                        }
                                        `}
                                    >

                                        {/* 사번 */}
                                        <td className="px-4 py-3">

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    handleSelectUser(
                                                        user.userId
                                                    )
                                                }
                                                disabled={saving}
                                                className="
                                                    w-full
                                                    text-left
                                                    font-medium
                                                    disabled:cursor-not-allowed
                                                "
                                            >
                                                {user.employeeNumber}
                                            </button>

                                        </td>

                                        {/* 사원명 */}
                                        <td className="px-4 py-3">

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    handleSelectUser(
                                                        user.userId
                                                    )
                                                }
                                                disabled={saving}
                                                className="
                                                    w-full
                                                    text-left
                                                    disabled:cursor-not-allowed
                                                "
                                            >
                                                {user.employeeName}
                                            </button>

                                        </td>

                                        {/* 로그인 아이디 */}
                                        <td className="px-4 py-3">

                                            {user.loginId}

                                        </td>

                                        {/* 소속부서 */}
                                        <td className="px-4 py-3">

                                            {user.departmentName ?? "-"}

                                        </td>

                                        {/* DB 기준 예외 권한 상태 */}
                                        <td
                                            className="
                                                px-4 py-3
                                                text-center
                                            "
                                        >

                                            <span
                                                className={`
                                                    inline-flex
                                                    min-w-12
                                                    justify-center
                                                    rounded
                                                    px-2 py-1
                                                    text-xs
                                                    font-medium
                                                    ${
                                                    user.overrideEnabled

                                                        ? "bg-blue-100 text-blue-700"

                                                        : "bg-slate-100 text-slate-500"
                                                }
                                                `}
                                            >

                                                {user.overrideEnabled
                                                    ? "ON"
                                                    : "OFF"
                                                }

                                            </span>

                                        </td>

                                    </tr>

                                ))

                            )}

                            </tbody>

                        </table>

                    </div>

                </div>

                {/* 우측: 선택한 사용자 정보 */}
                <div className="min-w-0">

                    <div
                        className="
                            flex h-14 items-center
                            justify-between
                            border-b border-slate-200
                            px-5
                        "
                    >

                        <h2
                            className="
                                text-base font-semibold
                                text-slate-800
                            "
                        >
                            선택 사용자 정보
                        </h2>

                        {/* 사용자별 예외 권한 ON/OFF 토글 */}
                        {selectedUser && (

                            <div
                                className="
                                    flex items-center
                                    gap-3
                                "
                            >

                                <span
                                    className="
                                        text-sm
                                        font-medium
                                        text-slate-600
                                    "
                                >
                                    예외 권한
                                </span>

                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={overrideEnabled}
                                    aria-label="사용자별 예외 권한 사용 여부"
                                    onClick={handleOverrideToggle}
                                    disabled={
                                        authLoading ||
                                        !canUpdate ||
                                        !configuration ||
                                        saving ||
                                        detailLoading
                                    }
                                    className={`
                                        relative
                                        inline-flex
                                        h-7 w-16
                                        shrink-0
                                        items-center
                                        rounded-full
                                        transition-colors
                                        focus-visible:outline-2
                                        focus-visible:outline-offset-2
                                        focus-visible:outline-blue-500
                                        disabled:cursor-not-allowed
                                        disabled:opacity-50
                                        ${
                                        overrideEnabled

                                            ? "bg-blue-600"

                                            : "bg-slate-300"
                                    }
                                    `}
                                >

                                    <span
                                        className={`
                                            absolute
                                            text-[10px]
                                            font-semibold
                                            ${
                                            overrideEnabled

                                                ? "left-2 text-white"

                                                : "right-2 text-slate-600"
                                        }
                                        `}
                                    >

                                        {overrideEnabled
                                            ? "ON"
                                            : "OFF"
                                        }

                                    </span>

                                    <span
                                        className={`
                                            absolute
                                            left-1
                                            h-5 w-5
                                            rounded-full
                                            bg-white
                                            shadow-sm
                                            transition-transform
                                            ${
                                            overrideEnabled

                                                ? "translate-x-9"

                                                : "translate-x-0"
                                        }
                                        `}
                                    />

                                </button>

                            </div>

                        )}

                    </div>

                    {!selectedUser ? (

                        <div
                            className="
                                flex h-[320px]
                                items-center
                                justify-center
                                text-sm text-slate-500
                            "
                        >
                            좌측 사용자 목록에서 사용자를 선택해 주세요.
                        </div>

                    ) : (

                        <div className="p-5">

                            <dl
                                className="
                                    divide-y
                                    divide-slate-100
                                    text-sm
                                "
                            >

                                {/* 사번 */}
                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        사번
                                    </dt>

                                    <dd
                                        className="
                                            font-medium
                                            text-slate-800
                                        "
                                    >
                                        {selectedUser.employeeNumber}
                                    </dd>

                                </div>

                                {/* 사원명 */}
                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        사원명
                                    </dt>

                                    <dd
                                        className="
                                            font-medium
                                            text-slate-800
                                        "
                                    >
                                        {selectedUser.employeeName}
                                    </dd>

                                </div>

                                {/* 로그인 아이디 */}
                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        로그인 아이디
                                    </dt>

                                    <dd className="text-slate-800">

                                        {selectedUser.loginId}

                                    </dd>

                                </div>

                                {/* 소속부서 */}
                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        소속부서
                                    </dt>

                                    <dd className="text-slate-800">

                                        {selectedUser.departmentName ?? "-"}

                                    </dd>

                                </div>

                                {/* 부여된 역할 */}
                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        부여된 역할
                                    </dt>

                                    <dd
                                        className="
                                            flex flex-wrap
                                            gap-1.5
                                        "
                                    >

                                        {selectedUser.roles.length === 0 ? (

                                            <span className="text-slate-500">
                                                -
                                            </span>

                                        ) : (

                                            selectedUser.roles.map((role) => (

                                                <span
                                                    key={role.roleId}
                                                    className="
                                                        rounded
                                                        border border-slate-200
                                                        bg-slate-50
                                                        px-2 py-1
                                                        text-xs
                                                        font-medium
                                                        text-slate-700
                                                    "
                                                >
                                                    {role.roleName}
                                                </span>

                                            ))

                                        )}

                                    </dd>

                                </div>

                                {/* 상세 기능 권한 */}
                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        상세 기능 권한
                                    </dt>

                                    <dd
                                        className="
                                            font-semibold
                                            text-blue-600
                                        "
                                    >

                                        {detailLoading

                                            ? "조회 중..."

                                            : configuration

                                                ? `${allowedCount} / ${displayPermissions.length}`

                                                : "-"
                                        }

                                    </dd>

                                </div>

                                {/* 예외 권한 개수 */}
                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        예외 권한
                                    </dt>

                                    <dd
                                        className="
                                            font-medium
                                            text-slate-800
                                        "
                                    >

                                        {detailLoading

                                            ? "조회 중..."

                                            : configuration

                                                ? `${exceptionCount}건`

                                                : "-"
                                        }

                                    </dd>

                                </div>

                            </dl>

                        </div>

                    )}

                </div>

            </section>

            {/* 하단: 메뉴 및 상세 기능 권한 */}
            <PermissionConfigurationPanel

                key={selectedUserId ?? "empty"}

                mode="USER"

                menus={
                    configuration?.menus ?? []
                }

                permissions={
                    displayPermissions
                }

                selectedMenuId={
                    selectedMenuId
                }

                onSelectMenu={
                    setSelectedMenuId
                }

                onPermissionChange={
                    handlePermissionChange
                }

                editable={
                    !authLoading &&
                    canUpdate &&
                    configuration !== null &&
                    overrideEnabled &&
                    !saving &&
                    !detailLoading
                }

                loading={
                    detailLoading
                }
            />

        </div>
    );
}
