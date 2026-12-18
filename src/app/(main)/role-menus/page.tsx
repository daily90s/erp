"use client";

import Button from "@/components/common/Button";
import PageHeader from "@/components/common/PageHeader";

import {
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import {
    Search,
    RotateCcw,
} from "lucide-react";

import { useAuth } from "@/components/providers/AuthProvider";

import { getRolesApi } from "@/features/roles/api";

import type { Role } from "@/features/roles/types";

import RoleMenuTransfer
    from "@/features/role-menus/components/RoleMenuTransfer";

import {
    fetchRoleMenuConfiguration,
    updateRoleMenuConfiguration,
    RoleMenuApiError,
} from "@/features/role-menus/api";

import type {
    RoleMenuConfiguration,
} from "@/features/role-menus/types";

import {
    useWorkspaceTabStatus,
} from "@/features/workspace/hooks/useWorkspaceTabStatus";

/**
 * 메뉴 접근 권한 관리 페이지
 *
 * - 메뉴 할당 대상 권한 조회
 * - 권한별 메뉴 접근 설정 조회
 * - 메뉴 할당 및 할당 해제
 * - 변경사항 취소 및 저장
 * - 동시 변경 충돌 처리
 */
export default function RoleMenusPage() {

    /**
     * 로그인 사용자 및 시스템 관리 권한
     */
    const {
        user,
        loading: authLoading,
    } = useAuth();

    /**
     * 메뉴 접근 권한 관리 조회 권한
     */
    const canRead =
        user?.canAccessSystemManagement === true &&
        user.permissions.includes("SYS_MENU_ACCESS_READ");

    /**
     * 메뉴 접근 권한 관리 수정 권한
     *
     * 조회 권한과 수정 권한을 모두 보유해야
     * 메뉴 할당 및 할당 해제가 가능합니다.
     */
    const canUpdate =
        canRead &&
        user?.permissions.includes("SYS_MENU_ACCESS_UPDATE");

    /**
     * 권한 목록 및 검색어
     */
    const [roles, setRoles] =
        useState<Role[]>([]);

    const [keyword, setKeyword] =
        useState("");

    /**
     * 선택 권한
     */
    const [selectedRoleId, setSelectedRoleId] =
        useState<number | null>(null);

    /**
     * 서버에서 조회한 원본 메뉴 설정
     */
    const [configuration, setConfiguration] =
        useState<RoleMenuConfiguration | null>(
            null
        );

    /**
     * 최초 조회한 직접 할당 메뉴 ID
     */
    const [originalMenuIds, setOriginalMenuIds] =
        useState<number[]>([]);

    /**
     * 화면에서 변경한 직접 할당 메뉴 ID
     */
    const [targetMenuIds, setTargetMenuIds] =
        useState<number[]>([]);

    /**
     * 조회 및 저장 상태
     */
    const [listLoading, setListLoading] =
        useState(true);

    const [detailLoading, setDetailLoading] =
        useState(false);

    const [saving, setSaving] =
        useState(false);

    /**
     * 오류 및 처리 결과 메시지
     */
    const [listError, setListError] =
        useState("");

    const [detailError, setDetailError] =
        useState("");

    const [saveError, setSaveError] =
        useState("");

    const [message, setMessage] =
        useState("");

    /**
     * 동시 변경 충돌 상태
     */
    const [hasConflict, setHasConflict] =
        useState(false);

    /**
     * 목록 및 상세 정보 재조회
     */
    const [listReloadKey, setListReloadKey] =
        useState(0);

    const [detailReloadKey, setDetailReloadKey] =
        useState(0);

    /**
     * 중복 저장 방지
     */
    const savingRef =
        useRef(false);

    /**
     * 원본과 변경된 메뉴 ID 비교
     *
     * 메뉴 ID의 배열 순서는 비교하지 않는다.
     */
    const hasChanges = useMemo(() => {

        if (
            originalMenuIds.length !==
            targetMenuIds.length
        ) {
            return true;
        }

        const originalMenuIdSet =
            new Set(originalMenuIds);

        return targetMenuIds.some(
            (menuId) =>
                !originalMenuIdSet.has(menuId)
        );

    }, [
        originalMenuIds,
        targetMenuIds,
    ]);

    /**
     * 업무 탭 작업 상태 연동
     */
    useWorkspaceTabStatus({
        isDirty: hasChanges,
        isSaving: saving,
    });

    /**
     * 신규 할당 및 할당 해제 건수
     */
    const changeSummary = useMemo(() => {

        const originalMenuIdSet =
            new Set(originalMenuIds);

        const targetMenuIdSet =
            new Set(targetMenuIds);

        const addedCount =
            targetMenuIds.filter(
                (menuId) =>
                    !originalMenuIdSet.has(menuId)
            ).length;

        const removedCount =
            originalMenuIds.filter(
                (menuId) =>
                    !targetMenuIdSet.has(menuId)
            ).length;

        return {
            addedCount,
            removedCount,
        };

    }, [
        originalMenuIds,
        targetMenuIds,
    ]);

    /**
     * 메뉴 설정 대상 권한 목록 조회
     *
     * 기존 권한 목록 API를 재사용한다.
     *
     * - 활성 권한만 표시
     * - 시스템 권한 제외
     * - ADMIN 및 USER 제외
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const listLookupInputs = [authLoading, canRead, listReloadKey] as const;
    const [previousListLookup, setPreviousListLookup] =
        useState<typeof listLookupInputs | null>(null);
    if (
        previousListLookup === null ||
        previousListLookup[0] !== authLoading ||
        previousListLookup[1] !== canRead ||
        previousListLookup[2] !== listReloadKey
    ) {
        setPreviousListLookup(listLookupInputs);
        if (!authLoading) {
            setListLoading(canRead);
            if (!canRead) {
                setRoles([]);
                setSelectedRoleId(null);
                setConfiguration(null);
                setOriginalMenuIds([]);
                setTargetMenuIds([]);
                setDetailLoading(false);
            } else {
                setListError("");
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

        let cancelled = false;

        async function loadRoles() {


            try {

                const data =
                    await getRolesApi();

                if (cancelled) {
                    return;
                }

                const configurableRoles =
                    data.filter(
                        (role) =>
                            role.use_yn === "Y" &&
                            !role.is_system &&
                            role.role_code !== "ADMIN" &&
                            role.role_code !== "USER"
                    );

                setRoles(configurableRoles);

                /**
                 * 재조회 결과에서 선택 권한이
                 * 제외된 경우 선택 상태 초기화
                 */
                setSelectedRoleId((previous) => {

                    if (previous === null) {
                        return null;
                    }

                    const exists =
                        configurableRoles.some(
                            (role) =>
                                role.role_id === previous
                        );

                    return exists
                        ? previous
                        : null;
                });

            } catch (error) {

                if (cancelled) {
                    return;
                }

                setRoles([]);
                setSelectedRoleId(null);

                setListError(
                    error instanceof Error
                        ? error.message
                        : "권한 목록 조회에 실패했습니다."
                );

            } finally {

                if (!cancelled) {
                    setListLoading(false);
                }
            }
        }

        void loadRoles();

        return () => {
            cancelled = true;
        };

    }, [
        authLoading,
        canRead,
        listReloadKey,
    ]);

    /**
     * 선택 권한의 메뉴 접근 설정 조회
     *
     * 권한 변경 시 이전 조회 요청을 취소하여
     * 다른 권한의 조회 결과가 반영되는 것을 방지한다.
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const detailLookupInputs = [authLoading, canRead, selectedRoleId, detailReloadKey] as const;
    const [previousDetailLookup, setPreviousDetailLookup] =
        useState<typeof detailLookupInputs | null>(null);
    if (
        previousDetailLookup === null ||
        previousDetailLookup[0] !== authLoading ||
        previousDetailLookup[1] !== canRead ||
        previousDetailLookup[2] !== selectedRoleId ||
        previousDetailLookup[3] !== detailReloadKey
    ) {
        setPreviousDetailLookup(detailLookupInputs);
        setConfiguration(null);
        setOriginalMenuIds([]);
        setTargetMenuIds([]);
        setDetailError("");
        setDetailLoading(!authLoading && canRead && selectedRoleId !== null);
        if (!authLoading && canRead && selectedRoleId !== null) {
            setHasConflict(false);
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

        const roleId =
            selectedRoleId;

        const controller =
            new AbortController();

        async function loadConfiguration() {


            try {

                const data =
                    await fetchRoleMenuConfiguration(
                        roleId,
                        controller.signal
                    );

                if (controller.signal.aborted) {
                    return;
                }

                if (data.role.roleId !== roleId) {
                    throw new Error(
                        "조회한 권한 정보가 일치하지 않습니다."
                    );
                }

                /**
                 * 상속 메뉴를 제외하고
                 * 직접 할당된 메뉴 ID만 저장 대상으로 관리
                 *
                 * 직접 할당과 상속이 중복된 메뉴는 포함한다.
                 */
                const directMenuIds =
                    data.menus
                        .filter(
                            (menu) =>
                                menu.directlyAssigned
                        )
                        .map(
                            (menu) =>
                                menu.menuId
                        );

                setConfiguration(data);

                setOriginalMenuIds(
                    [...directMenuIds]
                );

                setTargetMenuIds(
                    [...directMenuIds]
                );

            } catch (error) {

                if (controller.signal.aborted) {
                    return;
                }

                setDetailError(
                    error instanceof Error
                        ? error.message
                        : "메뉴 접근 권한 조회에 실패했습니다."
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
        authLoading,
        canRead,
        selectedRoleId,
        detailReloadKey,
    ]);

    /**
     * 권한 목록 검색
     */
    const filteredRoles = useMemo(() => {

        const normalizedKeyword =
            keyword.trim().toLowerCase();

        if (!normalizedKeyword) {
            return roles;
        }

        return roles.filter(
            (role) =>
                role.role_name
                    .toLowerCase()
                    .includes(normalizedKeyword) ||

                role.role_code
                    .toLowerCase()
                    .includes(normalizedKeyword)
        );

    }, [
        roles,
        keyword,
    ]);

    /**
     * 현재 선택한 권한 정보
     */
    const selectedRole =
        roles.find(
            (role) =>
                role.role_id === selectedRoleId
        ) ?? null;

    /**
     * 현재 선택 권한과 조회 결과 일치 여부
     */
    const hasValidConfiguration =
        configuration !== null &&
        selectedRole !== null &&
        configuration.role.roleId === selectedRoleId;

    /**
     * 메뉴 할당 변경 가능 여부
     */
    const canManage =
        !authLoading &&
        canUpdate &&
        hasValidConfiguration &&
        !listLoading &&
        !detailLoading &&
        !saving &&
        !hasConflict &&
        !detailError;

    /**
     * 권한 선택
     */
    function handleSelectRole(
        roleId: number
    ) {

        if (
            authLoading ||
            !canRead ||
            savingRef.current ||
            listLoading ||
            roleId === selectedRoleId
        ) {
            return;
        }

        const role =
            roles.find(
                (item) =>
                    item.role_id === roleId
            );

        if (!role) {
            return;
        }

        if (
            hasChanges &&
            !window.confirm(
                "저장하지 않은 변경사항이 있습니다.\n변경사항을 취소하고 다른 권한을 선택하시겠습니까?"
            )
        ) {
            return;
        }

        setConfiguration(null);
        setOriginalMenuIds([]);
        setTargetMenuIds([]);
        setDetailLoading(true);
        setDetailError("");
        setSaveError("");
        setMessage("");
        setHasConflict(false);

        setSelectedRoleId(roleId);
    }

    /**
     * 메뉴 할당 변경
     *
     * DB에는 즉시 반영하지 않고
     * 화면의 변경 상태만 관리한다.
     */
    function handleMenuChange(
        menuIds: number[]
    ) {

        if (
            !canManage ||
            savingRef.current ||
            !configuration
        ) {
            return;
        }

        const configurableMenuIdSet =
            new Set(
                configuration.menus.map(
                    (menu) => menu.menuId
                )
            );

        const nextMenuIds = [
            ...new Set(menuIds),
        ];

        /**
         * 현재 설정 가능한 메뉴 ID인지 확인
         */
        if (
            nextMenuIds.some(
                (menuId) =>
                    !configurableMenuIdSet.has(menuId)
            )
        ) {
            return;
        }

        /**
         * 상속으로만 할당된 메뉴를
         * 직접 할당 대상으로 추가하지 않는다.
         */
        const inheritedOnlyMenuIdSet =
            new Set(
                configuration.menus
                    .filter(
                        (menu) =>
                            menu.inherited &&
                            !menu.directlyAssigned
                    )
                    .map(
                        (menu) => menu.menuId
                    )
            );

        if (
            nextMenuIds.some(
                (menuId) =>
                    inheritedOnlyMenuIdSet.has(menuId)
            )
        ) {
            return;
        }

        setTargetMenuIds(nextMenuIds);
        setSaveError("");
        setMessage("");
    }

    /**
     * 변경사항 취소
     */
    function handleCancel() {

        if (
            !canManage ||
            savingRef.current ||
            !hasChanges
        ) {
            return;
        }

        if (
            !window.confirm(
                "변경사항을 취소하시겠습니까?"
            )
        ) {
            return;
        }

        setTargetMenuIds(
            [...originalMenuIds]
        );

        setSaveError("");
        setMessage("");
    }

    /**
     * 권한 목록 및 메뉴 설정 재조회
     */
    function handleReload() {

        if (
            authLoading ||
            !canRead ||
            savingRef.current
        ) {
            return;
        }

        if (
            hasChanges &&
            !window.confirm(
                "저장하지 않은 변경사항이 있습니다.\n변경사항을 취소하고 다시 조회하시겠습니까?"
            )
        ) {
            return;
        }

        setConfiguration(null);
        setOriginalMenuIds([]);
        setTargetMenuIds([]);
        setListLoading(true);
        setDetailLoading(
            selectedRoleId !== null
        );

        setListError("");
        setDetailError("");
        setSaveError("");
        setMessage("");
        setHasConflict(false);

        setListReloadKey(
            (previous) => previous + 1
        );

        setDetailReloadKey(
            (previous) => previous + 1
        );
    }

    /**
     * 메뉴 접근 권한 저장
     */
    async function handleSave() {

        if (
            !canManage ||
            !hasChanges ||
            savingRef.current ||
            selectedRoleId === null ||
            !configuration ||
            configuration.role.roleId !== selectedRoleId
        ) {
            return;
        }

        const confirmed =
            window.confirm(
                "메뉴 접근 권한 변경사항을 저장하시겠습니까?\n\n" +
                `신규 할당: ${changeSummary.addedCount}건\n` +
                `할당 해제: ${changeSummary.removedCount}건`
            );

        if (!confirmed) {
            return;
        }

        const roleId =
            selectedRoleId;

        const request = {
            originalMenuIds: [...originalMenuIds],
            targetMenuIds: [...targetMenuIds],
        };

        savingRef.current = true;

        setSaving(true);
        setSaveError("");
        setMessage("");

        try {

            const result =
                await updateRoleMenuConfiguration(
                    roleId,
                    request
                );

            /**
             * 저장 완료
             *
             * 기존 화면의 변경 상태를 제거하고
             * 서버에서 최신 메뉴 설정을 다시 조회한다.
             */
            setConfiguration(null);
            setOriginalMenuIds([]);
            setTargetMenuIds([]);
            setDetailLoading(true);
            setHasConflict(false);

            setMessage(
                "메뉴 접근 권한이 저장되었습니다. " +
                `(할당 ${result.addedCount}건, ` +
                `할당 해제 ${result.removedCount}건)`
            );

            setDetailReloadKey(
                (previous) => previous + 1
            );

        } catch (error) {

            /**
             * 다른 관리자가 먼저 변경한 경우
             *
             * 현재 변경사항은 유지하되
             * 추가 수정 및 저장을 제한한다.
             */
            if (
                error instanceof RoleMenuApiError &&
                error.status === 409
            ) {

                setHasConflict(true);

                setSaveError(
                    "다른 관리자가 메뉴 접근 권한을 변경했습니다. " +
                    "다시 조회한 후 설정해 주세요."
                );

                return;
            }

            setSaveError(
                error instanceof Error
                    ? error.message
                    : "메뉴 접근 권한 저장에 실패했습니다."
            );

        } finally {

            savingRef.current = false;

            setSaving(false);
        }
    }

    /**
     * 인증 정보 조회 중
     */
    if (authLoading) {

        return (
            <div className="flex min-h-[300px] items-center justify-center text-sm text-gray-500">
                사용자 권한을 확인하고 있습니다...
            </div>
        );
    }

    /**
     * 시스템 관리 권한이 없는 경우
     */
    if (!canRead) {

        return (
            <div className="flex min-h-[300px] items-center justify-center text-sm text-gray-500">
                메뉴 접근 권한 관리 화면에 접근할 수 없습니다.
            </div>
        );
    }

    return (
        <div className="flex min-w-0 flex-col gap-4">

            {/* 페이지 제목 및 재조회 */}
            <PageHeader
                title="메뉴 접근 권한 관리"
                description="권한별로 접근할 수 있는 메뉴를 설정합니다."
                actions={
                    <Button
                        type="button"
                        onClick={handleReload}
                        disabled={
                            saving ||
                            listLoading ||
                            detailLoading
                        }
                        variant="secondary" className="inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <RotateCcw size={16} />

                        다시 조회
                    </Button>
                }
            />

            {/* 권한 목록 조회 오류 */}
            {listError && (
                <div
                    role="alert"
                    className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                    {listError}
                </div>
            )}

            {/* 저장 오류 */}
            {saveError && (
                <div
                    role="alert"
                    className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                    {saveError}
                </div>
            )}

            {/* 저장 완료 메시지 */}
            {message && (
                <div
                    role="status"
                    className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
                >
                    {message}
                </div>
            )}

            {/* 권한 목록 및 메뉴 설정 영역 */}
            <div className="grid min-w-0 grid-cols-[280px_minmax(0,1fr)] items-start gap-4">

                {/* 좌측 권한 목록 */}
                <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white">

                    {/* 권한 목록 제목 */}
                    <div className="flex h-14 items-center justify-between border-b border-gray-200 px-4">

                        <h2 className="text-base font-semibold text-gray-900">
                            권한 목록
                        </h2>

                        <span className="text-xs text-gray-500">
                            {filteredRoles.length}건
                        </span>

                    </div>

                    {/* 권한 검색 */}
                    <div className="border-b border-gray-200 p-3">

                        <div className="relative">

                            <Search
                                size={16}
                                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                            />

                            <input
                                type="text"
                                value={keyword}
                                disabled={saving}
                                onChange={(event) =>
                                    setKeyword(
                                        event.target.value
                                    )
                                }
                                placeholder="권한명 또는 권한 코드 검색"
                                aria-label="권한 검색"
                                className="search-input w-full !pl-9"
                            />

                        </div>

                    </div>

                    {/* 권한 목록 */}
                    <div className="h-[520px] overflow-y-auto">

                        {listLoading ? (

                            <div className="flex h-full items-center justify-center p-4 text-sm text-gray-500">
                                권한 목록을 조회하고 있습니다...
                            </div>

                        ) : filteredRoles.length === 0 ? (

                            <div className="flex h-full items-center justify-center p-4 text-sm text-gray-500">
                                {keyword.trim()
                                    ? "검색 결과가 없습니다."
                                    : "설정 가능한 권한이 없습니다."}
                            </div>

                        ) : (

                            filteredRoles.map((role) => {

                                const isSelected =
                                    selectedRoleId ===
                                    role.role_id;

                                return (
                                    <button
                                        key={role.role_id}
                                        type="button"
                                        disabled={saving}
                                        aria-pressed={isSelected}
                                        onClick={() =>
                                            handleSelectRole(
                                                role.role_id
                                            )
                                        }
                                        className={`block w-full border-b border-gray-100 px-4 py-3 text-left last:border-b-0 disabled:cursor-not-allowed ${
                                            isSelected
                                                ? "bg-blue-50"
                                                : "hover:bg-gray-50"
                                        }`}
                                    >

                                        <div
                                            className={`break-words text-sm font-medium ${
                                                isSelected
                                                    ? "text-blue-700"
                                                    : "text-gray-900"
                                            }`}
                                        >
                                            {role.role_name}
                                        </div>

                                        <div className="mt-1 break-words text-xs text-gray-500">
                                            {role.role_code}
                                        </div>

                                    </button>
                                );
                            })

                        )}

                    </div>

                    {/* 전체 권한 건수 */}
                    <div className="border-t border-gray-200 px-4 py-3 text-xs text-gray-500">
                        전체 권한 {roles.length}건
                    </div>

                </section>

                {/* 우측 메뉴 설정 영역 */}
                <div className="flex min-w-0 flex-col gap-4">

                    {/* 선택 권한 정보 */}
                    <section className="rounded-lg border border-gray-200 bg-white">

                        <div className="flex h-14 items-center border-b border-gray-200 px-4">

                            <h2 className="text-base font-semibold text-gray-900">
                                선택 권한 정보
                            </h2>

                        </div>

                        {!selectedRole ? (

                            <div className="flex min-h-[100px] items-center justify-center p-4 text-sm text-gray-500">
                                권한을 선택해 주세요.
                            </div>

                        ) : (

                            <div className="p-4">

                                <dl className="grid grid-cols-2 gap-x-6 gap-y-4">

                                    {/* 권한명 */}
                                    <div>

                                        <dt className="text-xs text-gray-500">
                                            권한명
                                        </dt>

                                        <dd className="mt-1 break-words text-sm font-medium text-gray-900">
                                            {selectedRole.role_name}
                                        </dd>

                                    </div>

                                    {/* 권한 코드 */}
                                    <div>

                                        <dt className="text-xs text-gray-500">
                                            권한 코드
                                        </dt>

                                        <dd className="mt-1 break-words text-sm font-medium text-gray-900">
                                            {selectedRole.role_code}
                                        </dd>

                                    </div>

                                    {/* 권한 설명 */}
                                    <div className="col-span-2">

                                        <dt className="text-xs text-gray-500">
                                            권한 설명
                                        </dt>

                                        <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700">
                                            {selectedRole.role_description || "-"}
                                        </dd>

                                    </div>

                                </dl>

                                {/* 메뉴 변경 현황 */}
                                {hasValidConfiguration && (
                                    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-gray-100 pt-3 text-xs text-gray-500">

                                        <span>
                                            직접 할당 {targetMenuIds.length}건
                                        </span>

                                        <span>
                                            상속 {
                                            configuration.menus.filter(
                                                (menu) =>
                                                    menu.inherited
                                            ).length
                                        }건
                                        </span>

                                        {hasChanges && (
                                            <>

                                                <span className="font-medium text-blue-600">
                                                    신규 할당 {changeSummary.addedCount}건
                                                </span>

                                                <span className="font-medium text-red-600">
                                                    할당 해제 {changeSummary.removedCount}건
                                                </span>

                                            </>
                                        )}

                                    </div>
                                )}

                            </div>

                        )}

                    </section>

                    {/* 메뉴 할당 컴포넌트 */}
                    <RoleMenuTransfer

                        key={
                            `${selectedRoleId ?? "empty"}-${detailReloadKey}`
                        }

                        hasSelectedRole={
                            selectedRole !== null
                        }

                        loading={
                            detailLoading ||
                            listLoading ||
                            (
                                selectedRole !== null &&
                                !hasValidConfiguration &&
                                !detailError
                            )
                        }

                        saving={saving}

                        error={detailError}

                        canUpdate={
                            canUpdate &&
                            hasValidConfiguration &&
                            !hasConflict &&
                            !listLoading &&
                            !detailLoading
                        }

                        isDirty={hasChanges}

                        menus={
                            hasValidConfiguration
                                ? configuration.menus
                                : []
                        }

                        targetMenuIds={
                            targetMenuIds
                        }

                        onChange={
                            handleMenuChange
                        }

                        onCancel={
                            handleCancel
                        }

                        onSave={
                            handleSave
                        }
                    />

                </div>

            </div>

        </div>
    );
}
