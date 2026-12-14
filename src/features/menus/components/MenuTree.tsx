"use client";

import { useMemo, useState } from "react";
import {
    ChevronRight,
    ChevronDown,
    Plus,
    Search,
} from "lucide-react";

import {
    getMenuIcon,
} from "@/lib/menus/icons";

import type {
    Menu,
    MenuTreeNode,
} from "@/features/menus/types";

interface MenuTreeProps {
    menus: Menu[];
    selectedMenuId: number | null;
    loading: boolean;
    canCreate: boolean;
    disabled: boolean;
    onSelect: (menuId: number) => void;
    onCreate: () => void;
}

/**
 * 전체 메뉴 계층 구성
 */
function buildMenuTree(
    menus: Menu[]
): MenuTreeNode[] {

    const nodeMap =
        new Map<number, MenuTreeNode>();

    const roots: MenuTreeNode[] = [];

    for (const menu of menus) {
        nodeMap.set(menu.menu_id, {
            ...menu,
            children: [],
        });
    }

    for (const menu of menus) {

        const node = nodeMap.get(menu.menu_id)!;

        if (menu.parent_menu_id === null) {
            roots.push(node);
        } else {
            nodeMap
                .get(menu.parent_menu_id)
                ?.children.push(node);
        }
    }

    return roots;
}

/**
 * 메뉴 검색
 *
 * 검색 대상의 상위 계층도 함께 유지합니다.
 */
function filterMenuTree(
    nodes: MenuTreeNode[],
    keyword: string
): MenuTreeNode[] {

    if (!keyword) {
        return nodes;
    }

    return nodes.flatMap((node) => {

        const matched =
            node.menu_name
                .toLowerCase()
                .includes(keyword) ||
            node.menu_code
                .toLowerCase()
                .includes(keyword);

        const children = filterMenuTree(
            node.children,
            keyword
        );

        if (matched || children.length > 0) {
            return [{
                ...node,
                children,
            }];
        }

        return [];
    });
}

/**
 * 개별 메뉴 트리 항목
 */
function MenuTreeItem({
                          node,
                          depth,
                          selectedMenuId,
                          collapsedIds,
                          searching,
                          disabled,
                          onToggle,
                          onSelect,
                      }: {
    node: MenuTreeNode;
    depth: number;
    selectedMenuId: number | null;
    collapsedIds: Set<number>;
    searching: boolean;
    disabled: boolean;
    onToggle: (menuId: number) => void;
    onSelect: (menuId: number) => void;
}) {

    const MenuIcon =
        getMenuIcon(node.menu_icon);

    const hasChildren =
        node.children.length > 0;

    const expanded =
        searching ||
        !collapsedIds.has(node.menu_id);

    const selected =
        selectedMenuId === node.menu_id;

    return (
        <div>

            <div
                style={{
        paddingLeft: 8 + depth * 20,
    }}
    className={`flex min-h-11 items-center gap-1 rounded-md ${
        selected
            ? "bg-blue-50 text-blue-700"
            : "hover:bg-slate-50"
    }`}
>

    {hasChildren ? (
            <button
                type="button"
        disabled={disabled || searching}
        onClick={() =>
        onToggle(node.menu_id)
    }
        aria-expanded={expanded}
        aria-label={`${node.menu_name} 하위 메뉴`}
        className="shrink-0 rounded p-1"
            >
            {expanded ? (
                    <ChevronDown size={16} />
    ) : (
        <ChevronRight size={16} />
    )}
        </button>
    ) : (
        <span className="w-6 shrink-0" />
    )}

    <button
        type="button"
    disabled={disabled}
    onClick={() =>
    onSelect(node.menu_id)
}
    aria-current={
        selected ? "true" : undefined
    }
    className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-3 text-left"
    >

    <MenuIcon
        size={17}
    className="shrink-0"
    />

    <div className="min-w-0 flex-1">

    <div
        className={`truncate text-sm font-medium ${
        !node.is_available
            ? "text-slate-400"
            : ""
    }`}
>
    {node.menu_name}
    </div>

    <div className="truncate text-xs text-slate-400">
        {node.menu_code}
        </div>

        </div>

    {node.use_yn === "N" ? (
        <span className="shrink-0 rounded bg-slate-100 px-2 py-1 text-xs text-slate-500">
            비활성
            </span>
    ) : !node.is_available ? (
        <span className="shrink-0 text-xs text-amber-600">
            상위 비활성
        </span>
    ) : null}

    </button>

    </div>

    {hasChildren && expanded && (
        <div>
            {node.children.map((child) => (
                    <MenuTreeItem
                        key={child.menu_id}
                node={child}
                depth={depth + 1}
                selectedMenuId={selectedMenuId}
                collapsedIds={collapsedIds}
                searching={searching}
                disabled={disabled}
                onToggle={onToggle}
                onSelect={onSelect}
        />
    ))}
        </div>
    )}

    </div>
);
}

/**
 * 메뉴 관리 좌측 트리 영역
 */
export default function MenuTree({
                                     menus,
                                     selectedMenuId,
                                     loading,
                                     canCreate,
                                     disabled,
                                     onSelect,
                                     onCreate,
                                 }: MenuTreeProps) {

    const [keyword, setKeyword] = useState("");

    const [collapsedIds, setCollapsedIds] =
        useState<Set<number>>(new Set());

    const normalizedKeyword =
        keyword.trim().toLowerCase();

    const tree = useMemo(
        () => buildMenuTree(menus),
        [menus]
    );

    const filteredTree = useMemo(
        () => filterMenuTree(
            tree,
            normalizedKeyword
        ),
        [tree, normalizedKeyword]
    );

    function toggleMenu(menuId: number) {

        setCollapsedIds((previous) => {

            const next = new Set(previous);

            if (next.has(menuId)) {
                next.delete(menuId);
            } else {
                next.add(menuId);
            }

            return next;
        });
    }

    return (
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white">

        <div className="border-b border-slate-200 p-5">

        <div className="mb-4 flex items-center justify-between gap-3">

        <h2 className="text-lg font-semibold text-slate-800">
            메뉴 목록
    </h2>

    {canCreate && (
        <button
            type="button"
        disabled={disabled || loading}
        onClick={onCreate}
        className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
        <Plus size={16} />
        메뉴 등록
    </button>
    )}

    </div>

    <div className="relative">

    <Search
        size={17}
    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
    />

    <input
        type="search"
    value={keyword}
    onChange={(event) =>
    setKeyword(event.target.value)
}
    placeholder="메뉴명 또는 메뉴 코드 검색"
    aria-label="메뉴 검색"
    className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-blue-500"
        />

        </div>

        </div>

        <div className="max-h-[650px] min-h-[480px] overflow-auto p-3">

        {loading ? (
                <div className="py-16 text-center text-sm text-slate-500">
                    메뉴 목록을 불러오는 중입니다.
                </div>
) : filteredTree.length === 0 ? (
        <div className="py-16 text-center text-sm text-slate-500">
        {normalizedKeyword
            ? "검색 결과가 없습니다."
            : "등록된 메뉴가 없습니다."}
    </div>
) : (
        filteredTree.map((node) => (
            <MenuTreeItem
                key={node.menu_id}
    node={node}
    depth={0}
    selectedMenuId={selectedMenuId}
    collapsedIds={collapsedIds}
    searching={!!normalizedKeyword}
    disabled={disabled}
    onToggle={toggleMenu}
    onSelect={onSelect}
    />
))
)}

    </div>

    <div className="border-t border-slate-200 px-5 py-3 text-sm text-slate-500">
        전체 {menus.length}개 메뉴
    </div>

    </section>
);
}