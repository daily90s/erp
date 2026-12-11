"use client";

import {
    useMemo,
    useState,
} from "react";

import {
    ChevronDown,
    ChevronRight,
    Folder,
    FileText,
    Search,
} from "lucide-react";

import type {
    PermissionConfigurationMode,
    PermissionConfigurationMenu,
    PermissionConfigurationItem,
} from "@/features/permissions/configuration-types";

/**
 * 상세 권한 설정 공통 컴포넌트 Props
 */
interface PermissionConfigurationPanelProps {

    mode: PermissionConfigurationMode;

    menus: PermissionConfigurationMenu[];

    permissions: PermissionConfigurationItem[];

    selectedMenuId: number | null;

    onSelectMenu: (menuId: number) => void;

    onPermissionChange: (
        permissionId: number,
        isAllowed: boolean
    ) => void;

    editable: boolean;

    loading?: boolean;
}

/**
 * 메뉴 트리 항목 Props
 */
interface PermissionMenuTreeItemProps {

    menu: PermissionConfigurationMenu;

    depth: number;

    selectedMenuId: number | null;

    expandedMenuIds: ReadonlySet<number>;

    onToggleMenu: (menuId: number) => void;

    onSelectMenu: (menuId: number) => void;

    searching: boolean;
}

/**
 * 메뉴 검색
 *
 * 검색 조건과 일치하는 메뉴 및
 * 해당 메뉴의 상위 메뉴를 유지합니다.
 */
function filterMenus(
    menus: PermissionConfigurationMenu[],
    keyword: string
): PermissionConfigurationMenu[] {

    const normalizedKeyword =
        keyword.trim().toLowerCase();

    if (!normalizedKeyword) {
        return menus;
    }

    return menus.flatMap((menu) => {

        const matched =
            menu.menuName
                .toLowerCase()
                .includes(normalizedKeyword) ||

            menu.menuCode
                .toLowerCase()
                .includes(normalizedKeyword);

        // 상위 메뉴가 검색 조건과 일치하면
        // 해당 메뉴의 하위 메뉴도 함께 표시합니다.
        if (matched) {
            return [menu];
        }

        const children = filterMenus(
            menu.children,
            normalizedKeyword
        );

        if (children.length > 0) {

            return [{
                ...menu,
                children,
            }];
        }

        return [];
    });
}

/**
 * 메뉴 ID 기준 메뉴 조회
 *
 * 메뉴 계층의 깊이와 관계없이 탐색합니다.
 */
function findMenu(
    menus: PermissionConfigurationMenu[],
    menuId: number | null
): PermissionConfigurationMenu | null {

    if (menuId === null) {
        return null;
    }

    for (const menu of menus) {

        if (menu.menuId === menuId) {
            return menu;
        }

        const child = findMenu(
            menu.children,
            menuId
        );

        if (child) {
            return child;
        }
    }

    return null;
}

/**
 * 메뉴 트리 항목
 *
 * 하위 메뉴가 존재하는 경우
 * 재귀적으로 메뉴 트리를 구성합니다.
 */
function PermissionMenuTreeItem({
                                    menu,
                                    depth,
                                    selectedMenuId,
                                    expandedMenuIds,
                                    onToggleMenu,
                                    onSelectMenu,
                                    searching,
                                }: PermissionMenuTreeItemProps) {

    const hasChildren =
        menu.children.length > 0;

    const isExpanded =
        searching ||
        expandedMenuIds.has(menu.menuId);

    const isSelected =
        selectedMenuId === menu.menuId;

    const isSelectable =
        Boolean(menu.menuPath);

    return (

        <div>

            <div
                className={`
                    flex items-center
                    min-h-9 rounded-md
                    transition-colors
                    ${
            isSelected
                ? "bg-blue-50 text-blue-700"
                : "text-slate-700 hover:bg-slate-50"
        }
                `}
    style={{
        paddingLeft: `${depth * 18 + 8}px`,
    }}
>

    {/* 메뉴 펼치기 / 접기 */}
    {hasChildren ? (

            <button
                type="button"
        onClick={() =>
        onToggleMenu(menu.menuId)
    }
        disabled={searching}
        aria-expanded={isExpanded}
        aria-label={
            isExpanded
            ? `${menu.menuName} 접기`
            : `${menu.menuName} 펼치기`
    }
        className="
        flex h-7 w-7
        shrink-0 items-center
        justify-center
        rounded
        hover:bg-slate-200
        "
        >

        {isExpanded ? (

                    <ChevronDown
                        size={16}
                />

    ) : (

        <ChevronRight
            size={16}
        />

    )}

        </button>

    ) : (

        <span className="w-7 shrink-0" />

    )}

    {/* 메뉴 선택 */}
    <button
        type="button"
        onClick={() => {

            if (isSelectable) {

                onSelectMenu(
                    menu.menuId
                );

            } else if (hasChildren && !searching) {

                onToggleMenu(
                    menu.menuId
                );
            }
        }}
    aria-current={
        isSelected
        ? "true"
        : undefined
}
    className="
    flex min-w-0 flex-1
    items-center gap-2
    py-2 pr-3 text-left
    text-sm
    "
    >

    {isSelectable ? (

                <FileText
                    size={16}
            className="shrink-0"
                />

) : (

        <Folder
            size={16}
    className="shrink-0 text-slate-500"
        />

)}

    <span
        className={`
                            truncate
                            ${
        isSelected
            ? "font-semibold"
            : "font-medium"
    }
                        `}
>
    {menu.menuName}
    </span>

    </button>

    </div>

    {/* 하위 메뉴 */}
    {hasChildren && isExpanded && (

        <div>

            {menu.children.map((child) => (

                    <PermissionMenuTreeItem
                        key={child.menuId}
                menu={child}
                depth={depth + 1}
                selectedMenuId={selectedMenuId}
                expandedMenuIds={expandedMenuIds}
                onToggleMenu={onToggleMenu}
                onSelectMenu={onSelectMenu}
                searching={searching}
        />

    ))}

        </div>

    )}

    </div>
);
}

/**
 * 상세 권한 설정 공통 화면
 *
 * 역할별 상세 권한 설정 및
 * 사용자별 예외 권한 설정에서 사용합니다.
 */
export default function PermissionConfigurationPanel({

                                                         mode,

                                                         menus,

                                                         permissions,

                                                         selectedMenuId,

                                                         onSelectMenu,

                                                         onPermissionChange,

                                                         editable,

                                                         loading = false,

                                                     }: PermissionConfigurationPanelProps) {

    /**
     * 메뉴 검색어
     */
    const [menuKeyword, setMenuKeyword] =
        useState("");

    /**
     * 펼쳐진 메뉴 ID
     */
    const [expandedMenuIds, setExpandedMenuIds] =
        useState<Set<number>>(
            () => new Set<number>()
        );

    /**
     * 검색된 메뉴 목록
     */
    const filteredMenus = useMemo(
        () => filterMenus(
            menus,
            menuKeyword
        ),
        [menus, menuKeyword]
    );

    /**
     * 선택한 메뉴 정보
     */
    const selectedMenu = useMemo(
        () => findMenu(
            menus,
            selectedMenuId
        ),
        [menus, selectedMenuId]
    );

    /**
     * 선택한 메뉴의 상세 기능 권한
     */
    const selectedPermissions = useMemo(
        () => permissions

            .filter(
                (permission) =>
                    permission.menuId ===
                    selectedMenuId
            )

            .sort(
                (a, b) =>
                    a.sortOrder - b.sortOrder ||
                    a.permissionId - b.permissionId
            ),

        [permissions, selectedMenuId]
    );

    /**
     * 허용된 상세 기능 권한 개수
     */
    const allowedCount =
        selectedPermissions.filter(
            (permission) =>
                permission.isAllowed
        ).length;

    /**
     * 메뉴 펼치기 / 접기
     */
    function handleToggleMenu(
        menuId: number
    ): void {

        setExpandedMenuIds((previous) => {

            const next = new Set(previous);

            if (next.has(menuId)) {

                next.delete(menuId);

            } else {

                next.add(menuId);
            }

            return next;
        });
    }

    /**
     * 상세 기능 권한 수정 가능 여부
     *
     * 역할별 설정:
     * 상속받은 상세 기능 권한은 직접 해제할 수 없습니다.
     *
     * 사용자별 설정:
     * 예외 권한이 ON 상태인 경우에만 수정 가능합니다.
     */
    function canEditPermission(
        permission: PermissionConfigurationItem
    ): boolean {

        if (!editable || loading) {
            return false;
        }

        if (
            mode === "ROLE" &&
            permission.inherited
        ) {
            return false;
        }

        return true;
    }

    return (

        <section
            className="
    grid grid-cols-2
    min-h-[420px]
    overflow-hidden
    rounded-lg
    border border-slate-200
    bg-white
    "
    >

    {/* 좌측: 메뉴 목록 */}
    <div
    className="
    flex min-w-0 flex-col
    border-r border-slate-200
    "
    >

    {/* 메뉴 목록 헤더 */}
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
    메뉴 목록
    </h2>

    </div>

    {/* 메뉴 검색 */}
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
    value={menuKeyword}
    onChange={(event) =>
    setMenuKeyword(
        event.target.value
    )
}
    placeholder="메뉴명 또는 메뉴 코드 검색"
    aria-label="메뉴 검색"
    className="
    h-10 w-full
    rounded-md
    border border-slate-300
    bg-white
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

    {/* 메뉴 트리 영역 */}
    <div
        className="
    max-h-[420px]
    min-h-[280px]
    flex-1
    overflow-y-auto
    p-3
    "
    >

    {loading ? (

                <div
                    className="
            flex h-full
        items-center
        justify-center
        py-16
        text-sm
        text-slate-500
        "
    >
    메뉴를 불러오는 중입니다.
    </div>

) : filteredMenus.length === 0 ? (

            <div
                className="
        py-16 text-center
    text-sm text-slate-500
    "
    >

    {menuKeyword.trim()
            ? "검색 결과가 없습니다."
            : "설정 가능한 메뉴가 없습니다."
    }

    </div>

) : (

        filteredMenus.map((menu) => (

            <PermissionMenuTreeItem
                key={menu.menuId}
    menu={menu}
    depth={0}
    selectedMenuId={selectedMenuId}
    expandedMenuIds={expandedMenuIds}
    onToggleMenu={handleToggleMenu}
    onSelectMenu={onSelectMenu}
    searching={
        Boolean(
            menuKeyword.trim()
)
}
    />

))

)}

    </div>

    </div>

    {/* 우측: 상세 기능 권한 */}
    <div
        className="
    flex min-w-0 flex-col
    "
    >

    {/* 상세 기능 권한 헤더 */}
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
    상세 기능 권한
    </h2>

    {selectedMenu && (

        <span
            className="
        text-sm
        text-slate-500
        "
        >
        {allowedCount} / {selectedPermissions.length}
    </span>

    )}

    </div>

    {loading ? (

            <div
                className="
        flex flex-1
        items-center
        justify-center
        py-16
        text-sm text-slate-500
        "
        >
        상세 권한을 불러오는 중입니다.
    </div>

    ) : !selectedMenu ? (

            <div
                className="
        flex flex-1
        items-center
        justify-center
        py-16
        text-sm text-slate-500
        "
        >
        좌측 메뉴를 선택해 주세요.
    </div>

    ) : (

        <>

            {/* 선택한 메뉴 정보 */}
        <div
        className="
        border-b border-slate-100
        bg-slate-50
        px-5 py-4
        "
        >

        <div
            className="
        text-sm font-semibold
        text-slate-800
        "
        >
        {selectedMenu.menuName}
        </div>

        <div
        className="
        mt-1 text-xs
        text-slate-500
        "
        >
        {selectedMenu.menuCode}
        </div>

        </div>

        {/* 상세 기능 권한 목록 */}
        <div
            className="
        max-h-[420px]
        min-h-[260px]
        flex-1
        overflow-y-auto
        px-5 py-2
        "
        >

        {selectedPermissions.length === 0 ? (

                    <div
                        className="
                py-16
            text-center
            text-sm
            text-slate-500
            "
        >
        등록된 상세 기능 권한이 없습니다.
    </div>

    ) : (

        selectedPermissions.map(
            (permission) => {

                const disabled =
                    !canEditPermission(
                        permission
                    );

                return (

                    <label
                        key={
                        permission.permissionId
                    }
                className={`
                                                    flex items-start
                                                    gap-3
                                                    border-b
                                                    border-slate-100
                                                    py-4
                                                    last:border-b-0
                                                    ${
                    disabled
                        ? "cursor-not-allowed"
                        : "cursor-pointer"
                }
                                                `}
            >

                {/* 상세 권한 체크박스 */}
                <input
                    type="checkbox"
                checked={
                    permission.isAllowed
                }
                disabled={disabled}
                onChange={(event) =>
                onPermissionChange(
                    permission.permissionId,
                    event.target.checked
                )
            }
                className="
                mt-0.5
                h-4 w-4
                shrink-0
                rounded
                border-slate-300
                accent-blue-600
                disabled:opacity-50
                "
                />

                {/* 상세 권한 정보 */}
                <div
                className="
                min-w-0
                flex-1
                "
                >

                <div
                    className={`
                                                            text-sm
                                                            font-medium
                                                            ${
                    disabled
                        ? "text-slate-500"
                        : "text-slate-800"
                }
                                                        `}
            >
                {
                    permission.permissionName
                }
                </div>

                <div
                className="
                mt-1
                text-xs
                text-slate-500
                "
                >
                {
                    permission.permissionCode
                }
                </div>

                {permission.permissionDescription && (

                    <div
                        className="
                    mt-1
                    text-xs
                    leading-relaxed
                    text-slate-500
                    "
                    >
                    {
                        permission.permissionDescription
                    }
                    </div>

                )}

                {/* 역할 상속 안내 */}
                {mode === "ROLE" &&
                permission.inherited && (

                    <div
                        className="
                    mt-1
                    text-xs
                    text-slate-500
                    "
                    >
                    상속받은 권한
                </div>

                )}

                </div>

                </label>
            );
            }
        )

    )}

        </div>

        </>

    )}

    </div>

    </section>
);
}