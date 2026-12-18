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
    fetchPermissionConfigurationRoles,
    fetchRolePermissionConfiguration,
    updateRolePermissionConfiguration,
} from "@/features/permissions/configuration/api";

import type {
    PermissionRoleItem,
    RolePermissionConfiguration,
    PermissionConfigurationChange,
} from "@/features/permissions/configuration/types";

import {
    useWorkspaceTabStatus,
} from "@/features/workspace/hooks/useWorkspaceTabStatus";

/**
 * 역할별 상세 권한 설정 페이지
 */
export default function RolePermissionsPage() {

    /**
     * 로그인 사용자의 상세 기능 권한
     */
    const {
        hasPermission,
        loading: authLoading,
    } = useAuth();

    const canRead = hasPermission(
        "SYS_PERMISSION_DETAIL_READ"
    );

    const canUpdate =
        canRead &&
        hasPermission(
            "SYS_PERMISSION_DETAIL_UPDATE"
        );

    /**
     * 역할 목록 및 검색어
     */
    const [roles, setRoles] =
        useState<PermissionRoleItem[]>([]);

    const [keyword, setKeyword] =
        useState("");

    /**
     * 선택한 역할 및 메뉴
     */
    const [selectedRoleId, setSelectedRoleId] =
        useState<number | null>(null);

    const [selectedMenuId, setSelectedMenuId] =
        useState<number | null>(null);

    /**
     * 서버에서 조회한 원본 권한 설정 정보
     */
    const [configuration, setConfiguration] =
        useState<RolePermissionConfiguration | null>(
            null
        );

    /**
     * 화면에서 변경한 상세 권한
     *
     * permissionId : 변경된 허용 여부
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
     * 변경된 권한 개수
     */
    const changedCount =
        Object.keys(changes).length;

    const hasChanges =
        changedCount > 0;

    /**
     * 업무 탭 작업 상태 연동
     */
    useWorkspaceTabStatus({
        isDirty: hasChanges,
        isSaving: saving,
    });

    /**
     * 역할 목록 조회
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
                setRoles([]);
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

        async function loadRoles() {


            try {

                const data =
                    await fetchPermissionConfigurationRoles(
                        controller.signal
                    );

                if (!controller.signal.aborted) {

                    setRoles(data);
                }

            } catch (error) {

                if (controller.signal.aborted) {
                    return;
                }

                setError(
                    error instanceof Error
                        ? error.message
                        : "역할 목록 조회에 실패했습니다."
                );

            } finally {

                if (!controller.signal.aborted) {

                    setListLoading(false);
                }
            }
        }

        void loadRoles();

        return () => {
            controller.abort();
        };

    }, [
        authLoading,
        canRead,
    ]);

    /**
     * 선택한 역할의 상세 권한 조회
     *
     * 역할 변경 시 이전 요청을 취소하여
     * 조회 결과가 뒤섞이는 문제를 방지합니다.
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const detailLookupInputs = [selectedRoleId, reloadKey, authLoading, canRead] as const;
    const [previousDetailLookup, setPreviousDetailLookup] =
        useState<typeof detailLookupInputs | null>(null);
    if (
        previousDetailLookup === null ||
        previousDetailLookup[0] !== selectedRoleId ||
        previousDetailLookup[1] !== reloadKey ||
        previousDetailLookup[2] !== authLoading ||
        previousDetailLookup[3] !== canRead
    ) {
        setPreviousDetailLookup(detailLookupInputs);
        setDetailLoading(!authLoading && canRead && selectedRoleId !== null);
        setConfiguration(null);
        setSelectedMenuId(null);
        setChanges({});

        if (!authLoading && canRead && selectedRoleId !== null) {
            setError("");
        }
    }

    useEffect(() => {

        if (
            authLoading ||
            !canRead ||
            selectedRoleId === null
        ) {
            return;
        }

        const roleId = selectedRoleId;

        const controller =
            new AbortController();

        async function loadConfiguration() {

            try {

                const data =
                    await fetchRolePermissionConfiguration(
                        roleId,
                        controller.signal
                    );

                if (!controller.signal.aborted) {

                    setConfiguration(data);
                }

            } catch (error) {

                if (controller.signal.aborted) {
                    return;
                }

                setError(
                    error instanceof Error
                        ? error.message
                        : "상세 권한 조회에 실패했습니다."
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
        selectedRoleId,
        reloadKey,
        authLoading,
        canRead,
    ]);

    /**
     * 역할 검색
     *
     * 역할명 및 역할 코드 기준으로 검색합니다.
     */
    const filteredRoles = useMemo(() => {

        const normalizedKeyword =
            keyword.trim().toLowerCase();

        if (!normalizedKeyword) {
            return roles;
        }

        return roles.filter((role) =>

            role.roleName
                .toLowerCase()
                .includes(normalizedKeyword) ||

            role.roleCode
                .toLowerCase()
                .includes(normalizedKeyword)
        );

    }, [
        roles,
        keyword,
    ]);

    /**
     * 선택한 역할 정보
     */
    const selectedRole =
        configuration?.role ??

        roles.find(
            (role) =>
                role.roleId === selectedRoleId
        ) ??

        null;

    /**
     * 화면 표시용 상세 기능 권한
     *
     * 서버 원본 데이터에 화면 변경값을 적용합니다.
     * 저장하기 전까지 서버 원본은 변경하지 않습니다.
     */
    const displayPermissions = useMemo(() => {

        if (
            !configuration ||
            configuration.role.roleId !== selectedRoleId
        ) {
            return [];
        }

        return configuration.permissions.map(
            (permission) => ({

                ...permission,

                isAllowed:
                    changes[permission.permissionId] ??
                    permission.isAllowed,
            })
        );

    }, [
        configuration,
        selectedRoleId,
        changes,
    ]);

    /**
     * 허용된 전체 상세 권한 개수
     */
    const allowedCount =
        displayPermissions.filter(
            (permission) =>
                permission.isAllowed
        ).length;

    /**
     * 역할 선택
     *
     * 저장하지 않은 변경사항이 존재하면
     * 사용자 확인 후 역할을 변경합니다.
     */
    function handleSelectRole(
        roleId: number
    ): void {

        if (
            authLoading ||
            !canRead ||
            saving ||
            roleId === selectedRoleId
        ) {
            return;
        }

        if (hasChanges) {

            const confirmed = window.confirm(
                "저장하지 않은 변경사항이 있습니다. 다른 역할을 선택하시겠습니까?"
            );

            if (!confirmed) {
                return;
            }
        }

        setError("");

        setMessage("");

        setChanges({});

        setConfiguration(null);

        setSelectedMenuId(null);

        setDetailLoading(true);

        setSelectedRoleId(roleId);
    }

    /**
     * 상세 기능 권한 변경
     *
     * - 수정 권한 확인
     * - 상속 권한 변경 방지
     * - 서버 원본과 동일한 값으로 변경하면
     *   변경 목록에서 제거
     */
    function handlePermissionChange(
        permissionId: number,
        isAllowed: boolean
    ): void {

        if (
            authLoading ||
            !canUpdate ||
            !configuration ||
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

        if (
            !permission ||
            permission.inherited
        ) {
            return;
        }

        setMessage("");

        setChanges((previous) => {

            const next = {
                ...previous,
            };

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
     * DB에는 변경사항을 반영하지 않습니다.
     */
    function handleCancel(): void {

        if (
            !hasChanges ||
            saving
        ) {
            return;
        }

        const confirmed = window.confirm(
            "변경한 상세 권한을 취소하시겠습니까?"
        );

        if (!confirmed) {
            return;
        }

        setChanges({});

        setError("");

        setMessage("");
    }

    /**
     * 역할별 상세 권한 저장
     */
    async function handleSave(): Promise<void> {

        if (
            authLoading ||
            !canUpdate ||
            selectedRoleId === null ||
            !configuration ||
            configuration.role.roleId !== selectedRoleId ||
            !hasChanges ||
            saving ||
            detailLoading
        ) {
            return;
        }

        const confirmed = window.confirm(
            "변경한 상세 권한을 저장하시겠습니까?"
        );

        if (!confirmed) {
            return;
        }

        const roleId = selectedRoleId;

        /**
         * 서버 전달용 변경 권한 목록 구성
         */
        const permissionChanges:
            PermissionConfigurationChange[] =

            Object.entries(changes).map(
                ([permissionId, isAllowed]) => ({

                    permissionId:
                        Number(permissionId),

                    isAllowed,
                })
            );

        setSaving(true);

        setError("");

        setMessage("");

        try {

            /**
             * 상세 권한 저장 API 호출
             */
            const result =
                await updateRolePermissionConfiguration(
                    roleId,
                    {
                        changes: permissionChanges,
                    }
                );

            /**
             * 저장 성공 후 변경사항 초기화
             */
            setChanges({});

            setMessage(
                result.changedCount > 0
                    ? "상세 권한이 저장되었습니다."
                    : "변경된 상세 권한이 없습니다."
            );

            /**
             * 저장 이후 서버 기준 권한 재조회
             */
            try {

                const refreshed =
                    await fetchRolePermissionConfiguration(
                        roleId
                    );

                setConfiguration(refreshed);

            } catch {

                /**
                 * 저장은 완료되었지만 재조회에 실패한 경우
                 * 이전 권한 정보로 추가 수정하지 못하도록
                 * 화면을 초기화합니다.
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
                    : "상세 권한 저장에 실패했습니다."
            );

        } finally {

            setSaving(false);
        }
    }

    /**
     * 선택한 역할의 상세 권한 다시 조회
     */
    function handleReload(): void {

        if (
            authLoading ||
            !canRead ||
            selectedRoleId === null ||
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
     * 상세 권한 조회 권한 확인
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
                상세 권한 조회 권한이 없습니다.
            </div>
        );
    }

    return (

        <div className="space-y-5">

            {/* 페이지 제목 및 작업 버튼 */}
            <PageHeader
                title="역할별 상세 권한 설정"
                description="역할에 부여된 메뉴별 상세 기능 권한을 설정합니다."
                actions={
                    <div
                        className="
                            flex items-center gap-2
                        "
                    >

                        {/* 변경사항 개수 */}
                        {hasChanges && (

                            <span
                                className="
                                    mr-2 text-sm
                                    text-blue-600
                                "
                            >
                                변경사항 {changedCount}건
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

                    {selectedRoleId !== null && (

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

            {/* 상단: 역할 목록 및 선택 역할 정보 */}
            <section
                className="
                    grid grid-cols-2
                    overflow-hidden
                    rounded-lg
                    border border-slate-200
                    bg-white
                "
            >

                {/* 좌측: 역할 목록 */}
                <div
                    className="
                        min-w-0
                        border-r border-slate-200
                    "
                >

                    {/* 역할 목록 헤더 */}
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
                            역할 목록
                        </h2>

                        <span
                            className="
                                text-sm text-slate-500
                            "
                        >
                            {filteredRoles.length}건
                        </span>

                    </div>

                    {/* 역할 검색 */}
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
                                placeholder="역할명 또는 역할 코드 검색"
                                aria-label="역할 검색"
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

                    {/* 역할 목록 테이블 */}
                    <div
                        className="
                            h-[240px]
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
                                    역할 코드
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
                                    역할명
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
                                    구분
                                </th>

                            </tr>

                            </thead>

                            <tbody>

                            {listLoading ? (

                                <tr>

                                    <td
                                        colSpan={3}
                                        className="
                                            py-16
                                            text-center
                                            text-slate-500
                                        "
                                    >
                                        역할 목록을 불러오는 중입니다.
                                    </td>

                                </tr>

                            ) : filteredRoles.length === 0 ? (

                                <tr>

                                    <td
                                        colSpan={3}
                                        className="
                                            py-16
                                            text-center
                                            text-slate-500
                                        "
                                    >
                                        {keyword.trim()
                                            ? "검색 결과가 없습니다."
                                            : "설정 가능한 역할이 없습니다."
                                        }
                                    </td>

                                </tr>

                            ) : (

                                filteredRoles.map((role) => (

                                    <tr
                                        key={role.roleId}
                                        className={`
                                            border-b
                                            border-slate-100
                                            ${
                                            selectedRoleId === role.roleId
                                                ? "bg-blue-50 text-blue-700"
                                                : "text-slate-700 hover:bg-slate-50"
                                        }
                                        `}
                                    >

                                        <td className="px-4 py-3">

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    handleSelectRole(
                                                        role.roleId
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
                                                {role.roleCode}
                                            </button>

                                        </td>

                                        <td className="px-4 py-3">

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    handleSelectRole(
                                                        role.roleId
                                                    )
                                                }
                                                disabled={saving}
                                                className="
                                                    w-full
                                                    text-left
                                                    disabled:cursor-not-allowed
                                                "
                                            >
                                                {role.roleName}
                                            </button>

                                        </td>

                                        <td
                                            className="
                                                px-4 py-3
                                                text-center
                                            "
                                        >
                                            {role.isSystem
                                                ? "시스템"
                                                : "일반"
                                            }
                                        </td>

                                    </tr>

                                ))

                            )}

                            </tbody>

                        </table>

                    </div>

                </div>

                {/* 우측: 선택한 역할 정보 */}
                <div className="min-w-0">

                    <div
                        className="
                            flex h-14 items-center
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
                            선택 역할 정보
                        </h2>

                    </div>

                    {!selectedRole ? (

                        <div
                            className="
                                flex h-[280px]
                                items-center
                                justify-center
                                text-sm text-slate-500
                            "
                        >
                            좌측 역할 목록에서 역할을 선택해 주세요.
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

                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        역할 코드
                                    </dt>

                                    <dd
                                        className="
                                            font-medium
                                            text-slate-800
                                        "
                                    >
                                        {selectedRole.roleCode}
                                    </dd>

                                </div>

                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        역할명
                                    </dt>

                                    <dd
                                        className="
                                            font-medium
                                            text-slate-800
                                        "
                                    >
                                        {selectedRole.roleName}
                                    </dd>

                                </div>

                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        역할 구분
                                    </dt>

                                    <dd className="text-slate-800">
                                        {selectedRole.isSystem
                                            ? "시스템 역할"
                                            : "일반 역할"
                                        }
                                    </dd>

                                </div>

                                <div
                                    className="
                                        grid grid-cols-[140px_1fr]
                                        items-center py-3
                                    "
                                >

                                    <dt className="text-slate-500">
                                        사용 여부
                                    </dt>

                                    <dd className="text-slate-800">
                                        {selectedRole.useYn === "Y"
                                            ? "사용"
                                            : "사용 중지"
                                        }
                                    </dd>

                                </div>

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

                            </dl>

                        </div>

                    )}

                </div>

            </section>

            {/* 하단: 메뉴 및 상세 기능 권한 */}
            <PermissionConfigurationPanel

                key={selectedRoleId ?? "empty"}

                mode="ROLE"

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
