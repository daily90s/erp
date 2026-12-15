"use client";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";


import {
    useEffect,
    useMemo,
    useRef,
    useState,
    type FormEvent,
} from "react";

import { X } from "lucide-react";

import {
    MENU_ICON_OPTIONS,
    getMenuIcon,
} from "@/lib/menus/icons";

import {
    PROTECTED_MENU_CODES,
    getAdminOnlyMenuIds,
    getSystemManagementMenuIds,
} from "@/features/menus/policy";

import type {
    Menu,
    MenuStatus,
    CreateMenuInput,
    UpdateMenuInput,
} from "@/features/menus/types";

interface MenuFormProps {
    menu: Menu | null;
    menus: Menu[];
    isAdmin: boolean;
    canAccessSystemManagement: boolean;
    canCreate: boolean;
    canUpdate: boolean;
    canUpdateStatus: boolean;
    onClose: () => void;
    onCreate: (input: CreateMenuInput) => Promise<void>;
    onUpdate: (
        menuId: number,
        input: UpdateMenuInput
    ) => Promise<void>;
}

/**
 * 상위 메뉴 ID 계층 조회
 */
function getParentIds(
    menu: Menu | null,
    menus: Menu[]
): number[] {

    if (!menu) {
        return [];
    }

    const menuMap = new Map(
        menus.map((item) => [
            item.menu_id,
            item,
        ])
    );

    const ids: number[] = [];
    const visited = new Set([menu.menu_id]);

    let currentId = menu.parent_menu_id;

    while (
        currentId !== null &&
        !visited.has(currentId)
        ) {

        visited.add(currentId);

        const parent = menuMap.get(currentId);

        if (!parent) {
            break;
        }

        ids.unshift(currentId);

        currentId = parent.parent_menu_id;
    }

    return ids;
}

/**
 * 자기 자신 및 하위 메뉴 ID 조회
 *
 * 수정 시 상위 메뉴 선택 대상에서 제외합니다.
 */
function getExcludedIds(
    menu: Menu | null,
    menus: Menu[]
): Set<number> {

    const excluded = new Set<number>();

    if (!menu) {
        return excluded;
    }

    const pending = [menu.menu_id];

    while (pending.length > 0) {

        const menuId = pending.pop()!;

        if (excluded.has(menuId)) {
            continue;
        }

        excluded.add(menuId);

        for (const item of menus) {
            if (item.parent_menu_id === menuId) {
                pending.push(item.menu_id);
            }
        }
    }

    return excluded;
}

/**
 * 메뉴 등록 및 수정 모달
 */
export default function MenuForm({
                                     menu,
                                     menus,
                                     isAdmin,
                                     canAccessSystemManagement,
                                     canCreate,
                                     canUpdate,
                                     canUpdateStatus,
                                     onClose,
                                     onCreate,
                                     onUpdate,
                                 }: MenuFormProps) {

    const isEdit = menu !== null;

    const initialParentIds =
        getParentIds(menu, menus);

    const [depth, setDepth] = useState(
        initialParentIds.length + 1
    );

    const [parentIds, setParentIds] =
        useState<(number | null)[]>(
            initialParentIds
        );

    const [menuCode, setMenuCode] = useState(
        menu?.menu_code ?? ""
    );

    const [menuName, setMenuName] = useState(
        menu?.menu_name ?? ""
    );

    const [menuPath, setMenuPath] = useState(
        menu?.menu_path ?? ""
    );

    const [menuIcon, setMenuIcon] = useState(
        menu?.menu_icon ?? ""
    );

    const [sortOrder, setSortOrder] = useState(
        String(menu?.sort_order ?? 0)
    );

    const [useYn, setUseYn] =
        useState<MenuStatus>(
            menu?.use_yn ?? "Y"
        );

    const [saving, setSaving] = useState(false);

    const [error, setError] = useState("");

    const savingRef = useRef(false);
    const isWorkspaceActive = useWorkspaceTabActive();
    const initialValues = useRef({ depth, parentIds: [...parentIds], menuCode, menuName, menuPath, menuIcon, sortOrder, useYn });
    const initial = initialValues.current;

    useWorkspaceTabStatus({ isDirty: depth !== initial.depth || JSON.stringify(parentIds) !== JSON.stringify(initial.parentIds) || menuCode !== initial.menuCode || menuName !== initial.menuName || menuPath !== initial.menuPath || menuIcon !== initial.menuIcon || sortOrder !== initial.sortOrder || useYn !== initial.useYn, isSaving: saving });


    /**
     * ADMIN 전용 메뉴 및 하위 메뉴 ID 조회
     */
    const adminOnlyMenuIds = useMemo(
        () => getAdminOnlyMenuIds(menus),
        [menus]
    );

    /**
     * 현재 메뉴 관리 가능 여부
     *
     * ADMIN 전용 메뉴는 ADMIN만 수정할 수 있습니다.
     */
    const systemManagementMenuIds = useMemo(
        () => getSystemManagementMenuIds(menus),
        [menus]
    );

    const canManageMenu =
        !menu ||
        isAdmin ||
        (!adminOnlyMenuIds.has(menu.menu_id) &&
            (canAccessSystemManagement ||
                !systemManagementMenuIds.has(menu.menu_id)));

    const canEditInfo =
        canManageMenu &&
        (isEdit ? canUpdate : canCreate);

    const canEditParent =
        canEditInfo &&
        !menu?.is_protected;

    const canEditPath =
        canEditInfo &&
        !PROTECTED_MENU_CODES.has(
            menu?.menu_code ?? ""
        ) &&
        menu?.menu_code !== "DASHBOARD";

    const canEditStatus =
        canManageMenu &&
        (
            isEdit
                ? canUpdateStatus && !menu.is_protected
                : canCreate && canUpdateStatus
        );

    /**
     * 상위 메뉴 선택 제외 대상
     *
     * - 자기 자신 및 하위 메뉴
     * - ADMIN이 아닌 경우 ADMIN 전용 메뉴 및 하위 메뉴
     */
    const excludedIds = useMemo(() => {

        const ids = getExcludedIds(menu, menus);

        if (!isAdmin) {

            for (const menuId of adminOnlyMenuIds) {
                ids.add(menuId);
            }
        }

        if (!isAdmin && !canAccessSystemManagement) {
            for (const menuId of systemManagementMenuIds) {
                ids.add(menuId);
            }
        }

        return ids;

    }, [menu, menus, isAdmin, adminOnlyMenuIds, canAccessSystemManagement, systemManagementMenuIds]);

    /**
     * 현재 최대 Depth + 1
     */
    const maxDepth = useMemo(
        () => Math.max(
            0,
            ...menus.map(
                (item) =>
                    getParentIds(item, menus).length + 1
            )
        ) + 1,
        [menus]
    );

    const SelectedIcon = getMenuIcon(
        menuIcon || null
    );

    /**
     * ESC 모달 닫기
     */
    useEffect(() => {

        if (!isWorkspaceActive) return;

        function handleKeyDown(event: KeyboardEvent) {

            if (
                event.key === "Escape" &&
                !savingRef.current
            ) {
                onClose();
            }
        }

        window.addEventListener(
            "keydown",
            handleKeyDown
        );

        return () => {
            window.removeEventListener(
                "keydown",
                handleKeyDown
            );
        };

    }, [onClose, isWorkspaceActive]);

    /**
     * Depth 변경
     *
     * 기존 상위 메뉴 선택값 중 유지 가능한 값은 보존합니다.
     */
    function handleDepthChange(nextDepth: number) {

        setDepth(nextDepth);

        setParentIds((previous) =>
            Array.from(
                { length: nextDepth - 1 },
                (_, index) =>
                    previous[index] ?? null
            )
        );
    }

    /**
     * 상위 메뉴 선택
     *
     * 현재 계층이 변경되면 하위 선택값을 초기화합니다.
     */
    function handleParentChange(
        index: number,
        menuId: number | null
    ) {

        setParentIds((previous) =>
            Array.from(
                { length: depth - 1 },
                (_, currentIndex) => {

                    if (currentIndex < index) {
                        return previous[currentIndex] ?? null;
                    }

                    if (currentIndex === index) {
                        return menuId;
                    }

                    return null;
                }
            )
        );
    }

    /**
     * 해당 Depth에서 선택 가능한 상위 메뉴
     */
    function getParentOptions(index: number) {

        const parentId =
            index === 0
                ? null
                : parentIds[index - 1];

        if (
            index > 0 &&
            parentId == null
        ) {
            return [];
        }

        return menus.filter(
            (item) =>
                item.parent_menu_id === parentId &&
                !excludedIds.has(item.menu_id)
        );
    }

    /**
     * 메뉴 등록 및 수정 요청
     */
    async function handleSubmit(
        event: FormEvent<HTMLFormElement>
    ) {

        event.preventDefault();

        if (savingRef.current) {
            return;
        }

        setError("");

        /**
         * 저장 시점의 메뉴 관리 권한 재확인
         */
        if (
            !canManageMenu ||
            (!canEditInfo && !canEditStatus)
        ) {
            setError("메뉴 관리 권한이 없습니다.");
            return;
        }

        const code = menuCode.trim();

        const name = menuName.trim();

        const path =
            menuPath.trim().replace(/\/+$/, "") ||
            (
                menuPath.trim() === "/"
                    ? "/"
                    : null
            );

        const icon = menuIcon || null;

        const order = Number(sortOrder);

        if (
            !isEdit &&
            (
                !/^[A-Z][A-Z0-9_]*$/.test(code) ||
                code.length > 50
            )
        ) {
            setError(
                "메뉴 코드는 영문 대문자, 숫자, 밑줄을 사용하여 입력해 주세요."
            );
            return;
        }

        if (!name || name.length > 100) {
            setError("메뉴명을 입력해 주세요.");
            return;
        }

        if (
            sortOrder.trim() === "" ||
            !Number.isSafeInteger(order) ||
            order < 0 ||
            order > 2147483647
        ) {
            setError(
                "정렬 순서는 0 이상의 정수로 입력해 주세요."
            );
            return;
        }

        if (
            depth > 1 &&
            (
                parentIds.length !== depth - 1 ||
                parentIds.some((id) => id === null)
            )
        ) {
            setError(
                "모든 상위 메뉴를 선택해 주세요."
            );
            return;
        }

        const parentMenuId =
            depth === 1
                ? null
                : parentIds[depth - 2] ?? null;

        /**
         * ADMIN 전용 메뉴 하위 등록 및 이동 제한
         */
        if (
            !isAdmin &&
            parentMenuId !== null &&
            (adminOnlyMenuIds.has(parentMenuId) ||
                (!canAccessSystemManagement && systemManagementMenuIds.has(parentMenuId)))
        ) {
            setError(
                "관리 권한이 없는 시스템 메뉴는 상위 메뉴로 선택할 수 없습니다."
            );
            return;
        }

        if (
            path !== null &&
            (
                path.length > 255 ||
                !/^\/(?:[a-z0-9_-]+(?:\/[a-z0-9_-]+)*)?$/.test(path)
            )
        ) {
            setError(
                "메뉴 경로는 /로 시작하는 내부 업무 경로로 입력해 주세요."
            );
            return;
        }

        if (
            menu?.use_yn === "Y" &&
            useYn === "N" &&
            !window.confirm(
                "메뉴를 비활성화하면 하위 메뉴도 접근할 수 없습니다. 계속하시겠습니까?"
            )
        ) {
            return;
        }

        savingRef.current = true;
        setSaving(true);

        try {

            if (!menu) {

                if (!canCreate) {
                    throw new Error(
                        "메뉴 등록 권한이 없습니다."
                    );
                }

                await onCreate({
                    parentMenuId,
                    menuCode: code,
                    menuName: name,
                    menuPath: path,
                    menuIcon: icon,
                    sortOrder: order,
                    useYn: canEditStatus
                        ? useYn
                        : "Y",
                });

            } else {

                const input: UpdateMenuInput = {};

                if (canEditInfo) {

                    if (name !== menu.menu_name) {
                        input.menuName = name;
                    }

                    if (
                        canEditParent &&
                        parentMenuId !== menu.parent_menu_id
                    ) {
                        input.parentMenuId = parentMenuId;
                    }

                    if (
                        canEditPath &&
                        path !== menu.menu_path
                    ) {
                        input.menuPath = path;
                    }

                    if (icon !== menu.menu_icon) {
                        input.menuIcon = icon;
                    }

                    if (order !== menu.sort_order) {
                        input.sortOrder = order;
                    }
                }

                if (
                    canEditStatus &&
                    useYn !== menu.use_yn
                ) {
                    input.useYn = useYn;
                }

                if (Object.keys(input).length === 0) {
                    setError(
                        "변경된 항목이 없습니다."
                    );
                    return;
                }

                await onUpdate(
                    menu.menu_id,
                    input
                );
            }

            onClose();

        } catch (error) {

            setError(
                error instanceof Error
                    ? error.message
                    : "메뉴 저장에 실패했습니다."
            );

        } finally {

            savingRef.current = false;
            setSaving(false);
        }
    }

    const inputClass =
        "w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500";

    const labelClass =
        "mb-2 block text-sm font-medium text-slate-700";

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">

            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="menu-form-title"
                className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"
            >

                <div className="flex items-center justify-between border-b border-slate-200 px-6 py-5">

                    <h2
                        id="menu-form-title"
                        className="text-xl font-semibold text-slate-800"
                    >
                        {isEdit ? "메뉴 정보 수정" : "메뉴 등록"}
                    </h2>

                    <button
                        type="button"
                        disabled={saving}
                        onClick={onClose}
                        aria-label="닫기"
                        className="rounded p-1 text-slate-400 hover:bg-slate-100"
                    >
                        <X size={22} />
                    </button>

                </div>

                <form
                    onSubmit={handleSubmit}
                    className="flex min-h-0 flex-1 flex-col"
                >

                    <div className="space-y-5 overflow-y-auto p-6">

                        {/* Depth 및 상위 메뉴 */}

                        <div>

                            <label
                                htmlFor="menu-depth"
                                className={labelClass}
                            >
                                Depth
                            </label>

                            <select
                                id="menu-depth"
                                value={depth}
                                disabled={
                                    saving || !canEditParent
                                }
                                onChange={(event) =>
                                    handleDepthChange(
                                        Number(event.target.value)
                                    )
                                }
                                className={inputClass}
                            >
                                {Array.from(
                                    { length: maxDepth },
                                    (_, index) => index + 1
                                ).map((value) => (
                                    <option
                                        key={value}
                                        value={value}
                                    >
                                        Depth {value}
                                    </option>
                                ))}
                            </select>

                        </div>

                        {Array.from(
                            { length: depth - 1 },
                            (_, index) => (

                                <div key={index}>

                                    <label
                                        htmlFor={`menu-parent-${index}`}
                                        className={labelClass}
                                    >
                                        상위 메뉴 (Depth {index + 1})
                                    </label>

                                    <select
                                        id={`menu-parent-${index}`}
                                        value={parentIds[index] ?? ""}
                                        disabled={
                                            saving ||
                                            !canEditParent ||
                                            (
                                                index > 0 &&
                                                parentIds[index - 1] == null
                                            )
                                        }
                                        onChange={(event) =>
                                            handleParentChange(
                                                index,
                                                event.target.value
                                                    ? Number(event.target.value)
                                                    : null
                                            )
                                        }
                                        className={inputClass}
                                    >

                                        <option value="">
                                            상위 메뉴 선택
                                        </option>

                                        {getParentOptions(index).map(
                                            (item) => (
                                                <option
                                                    key={item.menu_id}
                                                    value={item.menu_id}
                                                >
                                                    {item.menu_name}
                                                    {" "}
                                                    ({item.menu_code})
                                                    {!item.is_available
                                                        ? " - 사용 불가"
                                                        : ""}
                                                </option>
                                            )
                                        )}

                                    </select>

                                </div>

                            )
                        )}

                        {/* 메뉴 기본 정보 */}

                        <div className="grid grid-cols-2 gap-4">

                            <div>

                                <label
                                    htmlFor="menu-code"
                                    className={labelClass}
                                >
                                    메뉴 코드 *
                                </label>

                                <input
                                    id="menu-code"
                                    value={menuCode}
                                    maxLength={50}
                                    disabled={
                                        saving ||
                                        isEdit ||
                                        !canCreate
                                    }
                                    onChange={(event) =>
                                        setMenuCode(
                                            event.target.value.toUpperCase()
                                        )
                                    }
                                    placeholder="MENU_CODE"
                                    required
                                    className={inputClass}
                                />

                            </div>

                            <div>

                                <label
                                    htmlFor="menu-name"
                                    className={labelClass}
                                >
                                    메뉴명 *
                                </label>

                                <input
                                    id="menu-name"
                                    value={menuName}
                                    maxLength={100}
                                    disabled={
                                        saving || !canEditInfo
                                    }
                                    onChange={(event) =>
                                        setMenuName(event.target.value)
                                    }
                                    required
                                    className={inputClass}
                                />

                            </div>

                        </div>

                        {/* 메뉴 경로 */}

                        <div>

                            <label
                                htmlFor="menu-path"
                                className={labelClass}
                            >
                                메뉴 경로
                            </label>

                            <input
                                id="menu-path"
                                value={menuPath}
                                maxLength={255}
                                disabled={
                                    saving || !canEditPath
                                }
                                onChange={(event) =>
                                    setMenuPath(event.target.value)
                                }
                                placeholder="/example"
                                className={inputClass}
                            />

                            <p className="mt-2 text-xs text-slate-500">
                                경로를 입력하지 않으면 메뉴 그룹으로 등록됩니다.
                            </p>

                        </div>

                        {/* 아이콘 */}

                        <div>

                            <label
                                htmlFor="menu-icon"
                                className={labelClass}
                            >
                                메뉴 아이콘
                            </label>

                            <div className="flex items-center gap-3">

                                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
                                    <SelectedIcon size={22} />
                                </div>

                                <select
                                    id="menu-icon"
                                    value={menuIcon}
                                    disabled={
                                        saving || !canEditInfo
                                    }
                                    onChange={(event) =>
                                        setMenuIcon(event.target.value)
                                    }
                                    className={inputClass}
                                >

                                    <option value="">
                                        기본 아이콘
                                    </option>

                                    {MENU_ICON_OPTIONS.map(
                                        (icon) => (
                                            <option
                                                key={icon}
                                                value={icon}
                                            >
                                                {icon}
                                            </option>
                                        )
                                    )}

                                </select>

                            </div>

                        </div>

                        {/* 정렬 순서 및 사용 상태 */}

                        <div className="grid grid-cols-2 gap-4">

                            <div>

                                <label
                                    htmlFor="menu-sort-order"
                                    className={labelClass}
                                >
                                    정렬 순서
                                </label>

                                <input
                                    id="menu-sort-order"
                                    type="number"
                                    min={0}
                                    max={2147483647}
                                    step={1}
                                    value={sortOrder}
                                    disabled={
                                        saving || !canEditInfo
                                    }
                                    onChange={(event) =>
                                        setSortOrder(event.target.value)
                                    }
                                    required
                                    className={inputClass}
                                />

                            </div>

                            <div>

                                <label
                                    htmlFor="menu-status"
                                    className={labelClass}
                                >
                                    사용 상태
                                </label>

                                <select
                                    id="menu-status"
                                    value={useYn}
                                    disabled={
                                        saving || !canEditStatus
                                    }
                                    onChange={(event) =>
                                        setUseYn(
                                            event.target.value === "N"
                                                ? "N"
                                                : "Y"
                                        )
                                    }
                                    className={inputClass}
                                >
                                    <option value="Y">
                                        활성
                                    </option>
                                    <option value="N">
                                        비활성
                                    </option>
                                </select>

                            </div>

                        </div>

                        {menu?.is_protected && (
                            <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                                시스템 보호 대상 메뉴는 상위 계층 및 사용 상태 변경이 제한됩니다.
                            </p>
                        )}

                        {error && (
                            <div
                                role="alert"
                                className="rounded-lg bg-red-50 p-3 text-sm text-red-600"
                            >
                                {error}
                            </div>
                        )}

                    </div>

                    <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">

                        <button
                            type="button"
                            disabled={saving}
                            onClick={onClose}
                            className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        >
                            취소
                        </button>

                        <button
                            type="submit"
                            disabled={
                                saving ||
                                (
                                    !canEditInfo &&
                                    !canEditStatus
                                )
                            }
                            className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                            {saving
                                ? "저장 중..."
                                : isEdit
                                    ? "저장"
                                    : "등록"}
                        </button>

                    </div>

                </form>

            </section>

        </div>
    );
}
