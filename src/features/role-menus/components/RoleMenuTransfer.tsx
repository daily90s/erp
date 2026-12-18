"use client";

import Button from "@/components/common/Button";
import Checkbox from "@/components/common/Checkbox";

import { useState } from "react";
import type { RoleMenuItem } from "../types";

/**
 * 메뉴 할당 컴포넌트 Props
 */
interface RoleMenuTransferProps {
    // 권한 선택 및 조회 상태
    hasSelectedRole: boolean;
    loading: boolean;
    saving: boolean;
    error: string;

    // 변경 가능 여부 및 변경 상태
    canUpdate: boolean;
    isDirty: boolean;

    // 메뉴 정보 및 직접 할당 대상
    menus: RoleMenuItem[];
    targetMenuIds: number[];

    // 이벤트 처리
    onChange: (menuIds: number[]) => void;
    onCancel: () => void;
    onSave: () => Promise<void>;
}

/**
 * 권한별 메뉴 할당 컴포넌트
 *
 * - 미할당 메뉴 및 할당 메뉴 조회
 * - 메뉴명, 메뉴 코드, 메뉴 경로 검색
 * - 체크박스 다중 선택
 * - 선택 및 전체 메뉴 할당
 * - 선택 및 전체 메뉴 할당 해제
 * - 상속 메뉴 보호
 * - 변경사항 취소 및 저장
 *
 * 실제 API 호출 및 저장 처리는 상위 페이지에서 담당한다.
 */
export default function RoleMenuTransfer({
                                             hasSelectedRole,
                                             loading,
                                             saving,
                                             error,
                                             canUpdate,
                                             isDirty,
                                             menus,
                                             targetMenuIds,
                                             onChange,
                                             onCancel,
                                             onSave,
                                         }: RoleMenuTransferProps) {

    // 미할당 메뉴 검색어
    const [availableKeyword, setAvailableKeyword] =
        useState("");

    // 할당 메뉴 검색어
    const [assignedKeyword, setAssignedKeyword] =
        useState("");

    // 미할당 메뉴 선택 상태
    const [selectedAvailableMenuIds, setSelectedAvailableMenuIds] =
        useState<number[]>([]);

    // 할당 메뉴 선택 상태
    const [selectedAssignedMenuIds, setSelectedAssignedMenuIds] =
        useState<number[]>([]);

    // 메뉴 할당 화면 표시 가능 여부
    const isReady =
        hasSelectedRole &&
        !loading &&
        !error;

    // 메뉴 할당 변경 가능 여부
    const canManage =
        isReady &&
        canUpdate &&
        !saving;

    // 현재 직접 할당 대상
    const targetMenuIdSet =
        new Set(targetMenuIds);

    /**
     * 미할당 메뉴
     *
     * 직접 할당되지 않았으며
     * 상속으로도 접근할 수 없는 메뉴
     */
    const availableMenus = menus.filter(
        (menu) =>
            !targetMenuIdSet.has(menu.menuId) &&
            !menu.inherited
    );

    /**
     * 할당 메뉴
     *
     * 직접 할당되었거나
     * 상속을 통해 접근할 수 있는 메뉴
     */
    const assignedMenus = menus.filter(
        (menu) =>
            targetMenuIdSet.has(menu.menuId) ||
            menu.inherited
    );

    /**
     * 메뉴 검색
     */
    function filterMenus(
        menuList: RoleMenuItem[],
        keyword: string
    ): RoleMenuItem[] {

        const search =
            keyword.trim().toLowerCase();

        if (!search) {
            return menuList;
        }

        return menuList.filter((menu) => {

            const searchText = [
                menu.menuName,
                menu.menuCode,
                menu.menuPath,
                ...menu.menuHierarchy,
            ]
                .join(" ")
                .toLowerCase();

            return searchText.includes(search);
        });
    }

    // 미할당 메뉴 검색 결과
    const filteredAvailableMenus =
        filterMenus(
            availableMenus,
            availableKeyword
        );

    // 할당 메뉴 검색 결과
    const filteredAssignedMenus =
        filterMenus(
            assignedMenus,
            assignedKeyword
        );

    /**
     * 할당 해제 가능 메뉴
     *
     * 직접 할당된 메뉴만 해제할 수 있다.
     * 상속으로만 할당된 메뉴는 제외한다.
     */
    const removableMenus =
        filteredAssignedMenus.filter(
            (menu) =>
                targetMenuIdSet.has(menu.menuId)
        );

    // 현재 검색 결과에 포함된 선택 메뉴
    const selectedAvailableMenus =
        filteredAvailableMenus.filter(
            (menu) =>
                selectedAvailableMenuIds.includes(
                    menu.menuId
                )
        );

    // 현재 검색 결과에 포함된 할당 해제 대상
    const selectedRemovableMenus =
        removableMenus.filter(
            (menu) =>
                selectedAssignedMenuIds.includes(
                    menu.menuId
                )
        );

    /**
     * 미할당 메뉴 선택
     */
    function handleToggleAvailableMenu(
        menuId: number
    ) {

        if (
            !canManage ||
            !filteredAvailableMenus.some(
                (menu) => menu.menuId === menuId
            )
        ) {
            return;
        }

        setSelectedAvailableMenuIds((previous) =>
            previous.includes(menuId)
                ? previous.filter(
                    (id) => id !== menuId
                )
                : [...previous, menuId]
        );
    }

    /**
     * 할당 메뉴 선택
     */
    function handleToggleAssignedMenu(
        menuId: number
    ) {

        if (
            !canManage ||
            !removableMenus.some(
                (menu) => menu.menuId === menuId
            )
        ) {
            return;
        }

        setSelectedAssignedMenuIds((previous) =>
            previous.includes(menuId)
                ? previous.filter(
                    (id) => id !== menuId
                )
                : [...previous, menuId]
        );
    }

    /**
     * 메뉴 할당
     */
    function handleAssign(
        menuIds: number[]
    ) {

        if (!canManage) {
            return;
        }

        const availableMenuIdSet = new Set(
            filteredAvailableMenus.map(
                (menu) => menu.menuId
            )
        );

        const validMenuIds = menuIds.filter(
            (menuId) =>
                availableMenuIdSet.has(menuId)
        );

        if (validMenuIds.length === 0) {
            return;
        }

        const nextMenuIds = [
            ...new Set([
                ...targetMenuIds,
                ...validMenuIds,
            ]),
        ];

        onChange(nextMenuIds);

        setSelectedAvailableMenuIds([]);
        setSelectedAssignedMenuIds([]);
    }

    /**
     * 메뉴 할당 해제
     *
     * 직접 할당 관계만 제거한다.
     * 상속 관계에는 영향을 주지 않는다.
     */
    function handleUnassign(
        menuIds: number[]
    ) {

        if (!canManage) {
            return;
        }

        const removableMenuIdSet = new Set(
            removableMenus.map(
                (menu) => menu.menuId
            )
        );

        const validMenuIdSet = new Set(
            menuIds.filter(
                (menuId) =>
                    removableMenuIdSet.has(menuId)
            )
        );

        if (validMenuIdSet.size === 0) {
            return;
        }

        const nextMenuIds =
            targetMenuIds.filter(
                (menuId) =>
                    !validMenuIdSet.has(menuId)
            );

        onChange(nextMenuIds);

        setSelectedAvailableMenuIds([]);
        setSelectedAssignedMenuIds([]);
    }

    /**
     * 변경사항 취소
     */
    function handleCancel() {

        if (!canManage || !isDirty) {
            return;
        }

        onCancel();

        setSelectedAvailableMenuIds([]);
        setSelectedAssignedMenuIds([]);
    }

    /**
     * 변경사항 저장
     */
    async function handleSave() {

        if (!canManage || !isDirty) {
            return;
        }

        await onSave();

        setSelectedAvailableMenuIds([]);
        setSelectedAssignedMenuIds([]);
    }

    /**
     * 메뉴 목록 출력
     */
    function renderMenuList(
        menuList: RoleMenuItem[],
        selectedMenuIds: number[],
        isAssignedList: boolean,
        emptyMessage: string
    ) {

        if (menuList.length === 0) {
            return (
                <div className="flex flex-1 items-center justify-center p-4 text-sm text-gray-500">
                    {emptyMessage}
                </div>
            );
        }

        return (
            <div className="min-h-0 flex-1 overflow-auto">

                {menuList.map((menu) => {

                    // 현재 직접 할당 여부
                    const isDirectlyAssigned =
                        targetMenuIdSet.has(
                            menu.menuId
                        );

                    // 상속으로만 할당된 메뉴
                    const isInheritedOnly =
                        menu.inherited &&
                        !isDirectlyAssigned;

                    // 메뉴 선택 가능 여부
                    const isSelectable =
                        canManage &&
                        (
                            !isAssignedList ||
                            isDirectlyAssigned
                        );

                    // 체크박스 선택 상태
                    const checked =
                        isSelectable &&
                        selectedMenuIds.includes(
                            menu.menuId
                        );

                    return (
                        <label
                            key={menu.menuId}
                            className={`flex items-center gap-3 border-b border-gray-100 px-3 py-3 last:border-b-0 ${
                                checked
                                    ? "bg-blue-50"
                                    : isInheritedOnly
                                        ? "bg-gray-50"
                                        : "hover:bg-gray-50"
                            } ${
                                isSelectable
                                    ? "cursor-pointer"
                                    : "cursor-default"
                            }`}
                        >

                            {/* 메뉴 선택 */}
                            <Checkbox

                                checked={checked}
                                disabled={!isSelectable}
                                aria-label={`${menu.menuName} 선택`}
                                onChange={() => {

                                    if (isAssignedList) {
                                        handleToggleAssignedMenu(
                                            menu.menuId
                                        );
                                    } else {
                                        handleToggleAvailableMenu(
                                            menu.menuId
                                        );
                                    }
                                }}
                                className="h-4 w-4 shrink-0 disabled:cursor-not-allowed"
                            />

                            {/* 메뉴 정보 */}
                            <div className="min-w-0 flex-1">

                                {/* 메뉴명 */}
                                <div className="break-words text-sm font-medium text-gray-900">
                                    {menu.menuName}
                                </div>

                                {/* 메뉴 코드 */}
                                <div className="break-words text-xs text-gray-500">
                                    {menu.menuCode}
                                </div>

                                {/* 메뉴 계층 */}
                                {menu.menuHierarchy.length > 0 && (
                                    <div className="mt-1 break-words text-xs text-gray-400">
                                        {menu.menuHierarchy.join(" > ")}
                                    </div>
                                )}

                            </div>

                            {/* 메뉴 할당 상태 */}
                            {isAssignedList && (
                                <div className="flex shrink-0 flex-col items-end gap-1">

                                    {isDirectlyAssigned && (
                                        <span className="rounded bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700">
                                            직접 할당
                                        </span>
                                    )}

                                    {menu.inherited && (
                                        <span className="rounded bg-gray-100 px-2 py-1 text-xs font-medium text-gray-600">
                                            상속
                                        </span>
                                    )}

                                </div>
                            )}

                        </label>
                    );
                })}

            </div>
        );
    }

    // 메뉴 이동 버튼 공통 스타일
    const transferButtonClassName =
        "flex h-9 w-9 items-center justify-center rounded-md border border-gray-300 bg-white text-lg text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40";

    return (
        <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-gray-200 bg-white p-4">

            {/* 메뉴 할당 설정 제목 */}
            <div className="mb-4 flex items-center justify-between gap-2">

                <h2 className="text-base font-semibold text-gray-900">
                    메뉴 할당 설정
                </h2>

                {isReady && isDirty && (
                    <span className="text-xs font-medium text-amber-600">
                        저장하지 않은 변경사항
                    </span>
                )}

            </div>

            {/* 권한 미선택 */}
            {!hasSelectedRole ? (

                <div className="flex flex-1 items-center justify-center p-4 text-sm text-gray-500">
                    권한을 선택해 주세요.
                </div>

            ) : loading ? (

                /* 메뉴 조회 중 */
                <div className="flex flex-1 items-center justify-center p-4 text-sm text-gray-500">
                    메뉴 정보를 조회하고 있습니다...
                </div>

            ) : error ? (

                /* 메뉴 조회 오류 */
                <div className="flex flex-1 items-center justify-center p-4 text-sm text-red-600">
                    {error}
                </div>

            ) : (

                <>

                    {/* 메뉴 할당 목록 영역 */}
                    <div className="grid min-h-[360px] flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3">

                        {/* 미할당 메뉴 */}
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border border-gray-200">

                            {/* 목록 제목 */}
                            <div className="flex items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-3">

                                <h3 className="text-sm font-semibold text-gray-800">
                                    미할당 메뉴
                                </h3>

                                <span className="text-xs text-gray-500">
                                    {filteredAvailableMenus.length}건
                                </span>

                            </div>

                            {/* 미할당 메뉴 검색 */}
                            <div className="border-b border-gray-200 p-3">

                                <input
                                    type="text"
                                    value={availableKeyword}
                                    disabled={saving}
                                    onChange={(e) => {

                                        setAvailableKeyword(
                                            e.target.value
                                        );

                                        setSelectedAvailableMenuIds([]);
                                    }}
                                    placeholder="메뉴명 또는 메뉴 코드 검색"
                                    aria-label="미할당 메뉴 검색"
                                    className="search-input w-full"
                                />

                            </div>

                            {renderMenuList(
                                filteredAvailableMenus,
                                selectedAvailableMenuIds,
                                false,
                                availableKeyword.trim()
                                    ? "검색 결과가 없습니다."
                                    : "미할당 메뉴가 없습니다."
                            )}

                        </div>

                        {/* 메뉴 이동 버튼 */}
                        <div className="flex flex-col items-center justify-center gap-2">

                            {canUpdate && (
                                <>

                                    {/* 선택 메뉴 할당 */}
                                    <button
                                        type="button"
                                        disabled={
                                            !canManage ||
                                            selectedAvailableMenus.length === 0
                                        }
                                        onClick={() =>
                                            handleAssign(
                                                selectedAvailableMenus.map(
                                                    (menu) => menu.menuId
                                                )
                                            )
                                        }
                                        aria-label="선택 메뉴 할당"
                                        title="선택 메뉴 할당"
                                        className={transferButtonClassName}
                                    >
                                        &gt;
                                    </button>

                                    {/* 검색 결과 전체 할당 */}
                                    <button
                                        type="button"
                                        disabled={
                                            !canManage ||
                                            filteredAvailableMenus.length === 0
                                        }
                                        onClick={() =>
                                            handleAssign(
                                                filteredAvailableMenus.map(
                                                    (menu) => menu.menuId
                                                )
                                            )
                                        }
                                        aria-label="검색 결과 전체 할당"
                                        title="검색 결과 전체 할당"
                                        className={transferButtonClassName}
                                    >
                                        &gt;&gt;
                                    </button>

                                    {/* 선택 메뉴 할당 해제 */}
                                    <button
                                        type="button"
                                        disabled={
                                            !canManage ||
                                            selectedRemovableMenus.length === 0
                                        }
                                        onClick={() =>
                                            handleUnassign(
                                                selectedRemovableMenus.map(
                                                    (menu) => menu.menuId
                                                )
                                            )
                                        }
                                        aria-label="선택 메뉴 할당 해제"
                                        title="선택 메뉴 할당 해제"
                                        className={transferButtonClassName}
                                    >
                                        &lt;
                                    </button>

                                    {/* 검색 결과 전체 할당 해제 */}
                                    <button
                                        type="button"
                                        disabled={
                                            !canManage ||
                                            removableMenus.length === 0
                                        }
                                        onClick={() =>
                                            handleUnassign(
                                                removableMenus.map(
                                                    (menu) => menu.menuId
                                                )
                                            )
                                        }
                                        aria-label="검색 결과 전체 할당 해제"
                                        title="검색 결과 전체 할당 해제"
                                        className={transferButtonClassName}
                                    >
                                        &lt;&lt;
                                    </button>

                                </>
                            )}

                        </div>

                        {/* 할당 메뉴 */}
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border border-gray-200">

                            {/* 목록 제목 */}
                            <div className="flex items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-3">

                                <h3 className="text-sm font-semibold text-gray-800">
                                    할당 메뉴
                                </h3>

                                <span className="text-xs text-gray-500">
                                    {filteredAssignedMenus.length}건
                                </span>

                            </div>

                            {/* 할당 메뉴 검색 */}
                            <div className="border-b border-gray-200 p-3">

                                <input
                                    type="text"
                                    value={assignedKeyword}
                                    disabled={saving}
                                    onChange={(e) => {

                                        setAssignedKeyword(
                                            e.target.value
                                        );

                                        setSelectedAssignedMenuIds([]);
                                    }}
                                    placeholder="메뉴명 또는 메뉴 코드 검색"
                                    aria-label="할당 메뉴 검색"
                                    className="search-input w-full"
                                />

                            </div>

                            {renderMenuList(
                                filteredAssignedMenus,
                                selectedAssignedMenuIds,
                                true,
                                assignedKeyword.trim()
                                    ? "검색 결과가 없습니다."
                                    : "할당 메뉴가 없습니다."
                            )}

                        </div>

                    </div>

                    {/* 메뉴 할당 안내 */}
                    <div className="mt-3 space-y-1 text-xs text-gray-500">

                        <p>
                            상속으로만 할당된 메뉴는 할당 해제할 수 없습니다.
                        </p>

                        <p>
                            직접 할당과 상속이 중복된 메뉴는 직접 할당을 해제하더라도 상속에 의해 유지됩니다.
                        </p>

                    </div>

                    {/* 메뉴 할당 설정 하단 영역 */}
                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-gray-200 pt-4">

                        {/* 메뉴 할당 현황 */}
                        <div className="flex items-center gap-3 text-xs text-gray-500">

                            <span>
                                미할당 메뉴 {availableMenus.length}건
                            </span>

                            <span>
                                할당 메뉴 {assignedMenus.length}건
                            </span>

                        </div>

                        {/* 변경사항 취소 및 저장 */}
                        {canUpdate && (
                            <div className="flex items-center gap-2">

                                <Button
                                    type="button"
                                    disabled={
                                        !canManage ||
                                        !isDirty
                                    }
                                    onClick={handleCancel}
                                    variant="secondary" className="disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    취소
                                </Button>

                                <Button
                                    type="button"
                                    disabled={
                                        !canManage ||
                                        !isDirty
                                    }
                                    onClick={() => {
                                        void handleSave();
                                    }}
                                    variant="primary" className="disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {saving
                                        ? "저장 중..."
                                        : "저장"}
                                </Button>

                            </div>
                        )}

                    </div>

                </>
            )}

        </div>
    );
}
