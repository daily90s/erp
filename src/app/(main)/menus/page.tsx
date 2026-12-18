"use client";

import PageHeader from "@/components/common/PageHeader";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import {
    useAuth,
} from "@/components/providers/AuthProvider";

import MenuTree from "@/features/menus/components/MenuTree";
import MenuInfo from "@/features/menus/components/MenuInfo";
import MenuForm from "@/features/menus/components/MenuForm";

import {
    getMenusApi,
    createMenuApi,
    updateMenuApi,
} from "@/features/menus/api";

import type {
    Menu,
    CreateMenuInput,
    UpdateMenuInput,
} from "@/features/menus/types";

import {
    getAdminOnlyMenuIds,
    getSystemManagementMenuIds,
} from "@/features/menus/policy";

/**
 * 메뉴 등록 및 수정 모달 상태
 */
type MenuFormState =
    | { mode: "create" }
    | { mode: "edit"; menu: Menu }
    | null;

/**
 * 메뉴 관리 페이지
 */
export default function MenusPage() {

    const {
        user,
        loading: authLoading,
        hasRole,
        hasPermission,
        refreshUser,
    } = useAuth();

    const isAdmin = hasRole("ADMIN");
    const canAccessSystemManagement =
        user?.canAccessSystemManagement === true;

    /**
     * 상세 기능 권한 확인
     */
    const canRead =
        hasPermission("SYS_MENU_READ");

    const canCreate =
        hasPermission("SYS_MENU_CREATE");

    const canUpdate =
        hasPermission("SYS_MENU_UPDATE");

    const canUpdateStatus =
        hasPermission("SYS_MENU_UPDATE_STATUS");

    /**
     * 메뉴 목록 및 선택 상태
     */
    const [menus, setMenus] =
        useState<Menu[]>([]);

    const [selectedMenuId, setSelectedMenuId] =
        useState<number | null>(null);

    const [loading, setLoading] =
        useState(true);

    const [mutating, setMutating] =
        useState(false);


    useWorkspaceTabStatus({ isDirty: false, isSaving: mutating });

    const [error, setError] =
        useState("");

    const [notice, setNotice] =
        useState("");

    const [formState, setFormState] =
        useState<MenuFormState>(null);

    /**
     * 중복 저장 및 이전 조회 응답 방지
     */
    const mutatingRef = useRef(false);

    const requestIdRef = useRef(0);

    /**
     * 현재 선택된 메뉴
     *
     * 전체 메뉴 조회 API에 상세 정보가 포함되어
     * 별도의 상세 조회 요청 없이 구성합니다.
     */
    const selectedMenu =
        menus.find(
            (menu) =>
                menu.menu_id === selectedMenuId
        ) ?? null;

    /**
     * SYS 계층 관리 권한과 ADMIN 전용 구조 보호를 각각 확인합니다.
     */
    const adminOnlyMenuIds =
        getAdminOnlyMenuIds(menus);

    const systemManagementMenuIds = getSystemManagementMenuIds(menus);

    const canManageSelectedMenu =
        selectedMenu !== null &&
        (
            isAdmin ||
            (!adminOnlyMenuIds.has(selectedMenu.menu_id) &&
                (canAccessSystemManagement ||
                    !systemManagementMenuIds.has(selectedMenu.menu_id)))
        );

    /**
     * 전체 메뉴 목록 조회
     */
    const fetchMenus = useCallback(
        async (
            preferredMenuId?: number,
            signal?: AbortSignal
        ): Promise<boolean> => {

            if (!canRead) {
                return false;
            }

            const requestId =
                ++requestIdRef.current;


            // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
            return await getMenusApi(signal)
                .then((data) => {
                    /**
                     * 이전 요청 응답 무시
                     */
                    if (
                        signal?.aborted ||
                        requestId !== requestIdRef.current
                    ) {
                        return false;
                    }

                    setMenus(data);

                    /**
                     * 기존 선택 메뉴 유지
                     *
                     * 신규 등록 후에는 등록된 메뉴를 선택합니다.
                     */
                    setSelectedMenuId((previous) => {

                        const targetId =
                            preferredMenuId ?? previous;

                        if (
                            targetId !== null &&
                            data.some(
                                (menu) =>
                                    menu.menu_id === targetId
                            )
                        ) {
                            return targetId;
                        }

                        return data[0]?.menu_id ?? null;
                    });

                    return true;
                })
                .catch((error: unknown) => {
                    if (
                        signal?.aborted ||
                        requestId !== requestIdRef.current
                    ) {
                        return false;
                    }

                    setError(
                        error instanceof Error
                            ? error.message
                            : "메뉴 목록 조회에 실패했습니다."
                    );

                    return false;
                })
                .finally(() => {
                    if (
                        !signal?.aborted &&
                        requestId === requestIdRef.current
                    ) {
                        setLoading(false);
                    }
                });
        },
        [canRead]
    );

    async function loadMenus(preferredMenuId?: number, signal?: AbortSignal) {
        if (!canRead) return false;
        setLoading(true);
        setError("");
        return fetchMenus(preferredMenuId, signal);
    }

    /**
     * 초기 메뉴 목록 조회
     *
     * 조회 권한 변경 시 다시 검사합니다.
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const menuLookupInputs = [authLoading, canRead] as const;
    const [previousMenuLookup, setPreviousMenuLookup] =
        useState<typeof menuLookupInputs | null>(null);
    if (
        previousMenuLookup === null ||
        previousMenuLookup[0] !== authLoading ||
        previousMenuLookup[1] !== canRead
    ) {
        setPreviousMenuLookup(menuLookupInputs);
        if (!authLoading) {
            setLoading(canRead);
            if (!canRead) {
                setMenus([]);
                setSelectedMenuId(null);
                setFormState(null);
            } else {
                setError("");
            }
        }
    }

    useEffect(() => {

        if (authLoading) {
            return;
        }

        if (!canRead) {
            requestIdRef.current++;
            return;
        }

        const controller =
            new AbortController();

        void fetchMenus(
            undefined,
            controller.signal
        );

        return () => {

            controller.abort();

            requestIdRef.current += 1;
        };

    }, [
        authLoading,
        canRead,
        fetchMenus,
    ]);

    /**
     * 메뉴 선택
     */
    function handleSelectMenu(
        menuId: number
    ) {

        if (
            mutatingRef.current ||
            !canRead
        ) {
            return;
        }

        setSelectedMenuId(menuId);
        setNotice("");
    }

    /**
     * 메뉴 등록 모달 열기
     */
    function handleOpenCreate() {

        if (
            !canCreate ||
            mutatingRef.current
        ) {
            return;
        }

        setNotice("");

        setFormState({
            mode: "create",
        });
    }

    /**
     * 메뉴 수정 모달 열기
     */
    function handleOpenEdit() {

        if (
            !selectedMenu ||
            !canManageSelectedMenu ||
            mutatingRef.current
        ) {
            return;
        }

        const canEdit =
            canUpdate ||
            (
                canUpdateStatus &&
                !selectedMenu.is_protected
            );

        if (!canEdit) {
            return;
        }

        setNotice("");

        setFormState({
            mode: "edit",
            menu: selectedMenu,
        });
    }

    /**
     * 모달 닫기
     */
    const handleCloseForm =
        useCallback(() => {

            if (mutatingRef.current) {
                return;
            }

            setFormState(null);

        }, []);

    /**
     * 메뉴 변경 이후 목록 및 인증 정보 갱신
     *
     * DB 저장 성공과 화면 갱신 실패를 구분합니다.
     * 저장에 성공한 요청을 다시 실행하지 않도록 처리합니다.
     */
    async function refreshAfterMutation(
        menuId: number,
        successMessage: string
    ) {

        const refreshed =
            await loadMenus(menuId);

        let authRefreshed = true;

        try {

            await refreshUser();

        } catch {

            authRefreshed = false;
        }

        if (refreshed && authRefreshed) {

            setNotice(successMessage);

        } else {

            setNotice(
                `${successMessage} 화면 정보 갱신에 실패했습니다. 새로고침해 주세요.`
            );
        }
    }

    /**
     * 메뉴 등록
     */
    async function handleCreateMenu(
        input: CreateMenuInput
    ): Promise<void> {

        if (!canRead || !canCreate) {
            throw new Error(
                "메뉴 등록 권한이 없습니다."
            );
        }

        if (mutatingRef.current) {
            throw new Error(
                "메뉴 저장 작업이 진행 중입니다."
            );
        }

        mutatingRef.current = true;

        setMutating(true);
        setNotice("");

        try {

            const createdMenu =
                await createMenuApi(input);

            /**
             * 등록 성공 후 즉시 로컬 목록 반영
             */
            setMenus((previous) =>
                [...previous, createdMenu].sort(
                    (a, b) =>
                        a.sort_order - b.sort_order ||
                        a.menu_id - b.menu_id
                )
            );

            setSelectedMenuId(
                createdMenu.menu_id
            );

            await refreshAfterMutation(
                createdMenu.menu_id,
                "메뉴가 등록되었습니다."
            );

        } finally {

            mutatingRef.current = false;

            setMutating(false);
        }
    }

    /**
     * 메뉴 정보 및 상태 수정
     */
    async function handleUpdateMenu(
        menuId: number,
        input: UpdateMenuInput
    ): Promise<void> {

        if (
            !canRead ||
            (!canUpdate && !canUpdateStatus)
        ) {
            throw new Error(
                "메뉴 수정 권한이 없습니다."
            );
        }

        if (mutatingRef.current) {
            throw new Error(
                "메뉴 저장 작업이 진행 중입니다."
            );
        }

        mutatingRef.current = true;

        setMutating(true);
        setNotice("");

        try {

            const updatedMenu =
                await updateMenuApi(
                    menuId,
                    input
                );

            /**
             * 수정 성공 후 즉시 로컬 목록 반영
             */
            setMenus((previous) =>
                previous
                    .map((menu) =>
                        menu.menu_id === menuId
                            ? updatedMenu
                            : menu
                    )
                    .sort(
                        (a, b) =>
                            a.sort_order - b.sort_order ||
                            a.menu_id - b.menu_id
                    )
            );

            setSelectedMenuId(
                updatedMenu.menu_id
            );

            /**
             * 상위 메뉴 상태 변경으로 영향을 받는
             * 하위 메뉴까지 다시 조회합니다.
             */
            await refreshAfterMutation(
                updatedMenu.menu_id,
                "메뉴 정보가 수정되었습니다."
            );

        } finally {

            mutatingRef.current = false;

            setMutating(false);
        }
    }

    /**
     * 인증 정보 로딩
     */
    if (authLoading) {

        return (
            <div className="p-6 text-sm text-slate-500">
                권한 정보를 확인하는 중입니다.
            </div>
        );
    }

    /**
     * 메뉴 조회 권한이 없는 경우
     */
    if (!canRead) {

        return (
            <div className="p-6">

                <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">

                    <h2 className="text-lg font-semibold text-slate-800">
                        접근 권한이 없습니다.
                    </h2>

                    <p className="mt-2 text-sm text-slate-500">
                        메뉴 관리 조회 권한이 필요합니다.
                    </p>

                </div>

            </div>
        );
    }

    return (
        <div className="space-y-5 p-6">

            {/* 페이지 제목 */}

            <PageHeader title="메뉴 관리" description="ERP 메뉴의 계층 구조 및 기본 정보를 관리합니다." />

            {/* 처리 결과 */}

            {notice && (
                <div
                    role="status"
                    className="flex items-center justify-between rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-700"
                >

                    <span>{notice}</span>

                    <button
                        type="button"
                        onClick={() => setNotice("")}
                        className="ml-3 shrink-0 text-blue-600"
                    >
                        닫기
                    </button>

                </div>
            )}

            {/* 오류 및 재조회 */}

            {error && (
                <div
                    role="alert"
                    className="flex items-center justify-between gap-3 rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600"
                >

                    <span>{error}</span>

                    <button
                        type="button"
                        disabled={loading || mutating}
                        onClick={() => void loadMenus()}
                        className="shrink-0 rounded border border-red-200 bg-white px-3 py-1.5 disabled:opacity-50"
                    >
                        다시 조회
                    </button>

                </div>
            )}

            {/* 좌측 메뉴 트리 / 우측 상세 정보 */}

            <div className="grid grid-cols-[minmax(0,38fr)_minmax(0,62fr)] items-start gap-4">

                <MenuTree
                    menus={menus}
                    selectedMenuId={selectedMenuId}
                    loading={loading}
                    canCreate={canCreate}
                    disabled={
                        mutating ||
                        formState !== null ||
                        !!error
                    }
                    onSelect={handleSelectMenu}
                    onCreate={handleOpenCreate}
                />

                <MenuInfo
                    menu={selectedMenu}
                    menus={menus}
                    loading={loading}
                    disabled={
                        mutating ||
                        formState !== null ||
                        !!error
                    }
                    canUpdate={
                        canUpdate &&
                        canManageSelectedMenu
                    }
                    canUpdateStatus={
                        canUpdateStatus &&
                        canManageSelectedMenu
                    }
                    onEdit={handleOpenEdit}
                />

            </div>

            {/* 메뉴 등록 및 수정 모달 */}

            {formState && (
                <MenuForm
                    key={
                        formState.mode === "edit"
                            ? `edit-${formState.menu.menu_id}`
                            : "create"
                    }
                    menu={
                        formState.mode === "edit"
                            ? formState.menu
                            : null
                    }
                    menus={menus}
                    isAdmin={isAdmin}
                    canAccessSystemManagement={canAccessSystemManagement}
                    canCreate={canCreate}
                    canUpdate={canUpdate}
                    canUpdateStatus={canUpdateStatus}
                    onClose={handleCloseForm}
                    onCreate={handleCreateMenu}
                    onUpdate={handleUpdateMenu}
                />
            )}

        </div>
    );
}
