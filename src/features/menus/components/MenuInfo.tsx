"use client";

import {
    Pencil,
    ShieldCheck,
    FolderTree,
} from "lucide-react";

import {
    getMenuIcon,
} from "@/lib/menus/icons";

import type {
    Menu,
} from "@/features/menus/types";

interface MenuInfoProps {
    menu: Menu | null;
    menus: Menu[];
    loading: boolean;
    disabled: boolean;
    canUpdate: boolean;
    canUpdateStatus: boolean;
    onEdit: () => void;
}

/**
 * 메뉴의 전체 상위 계층 조회
 */
function getMenuHierarchy(
    menu: Menu,
    menus: Menu[]
): Menu[] {

    const menuMap = new Map(
        menus.map((item) => [
            item.menu_id,
            item,
        ])
    );

    const hierarchy: Menu[] = [];

    const visited = new Set<number>();

    let current: Menu | undefined = menu;

    while (
        current &&
        !visited.has(current.menu_id)
        ) {

        visited.add(current.menu_id);

        hierarchy.unshift(current);

        current =
            current.parent_menu_id === null
                ? undefined
                : menuMap.get(
                    current.parent_menu_id
                );
    }

    return hierarchy;
}

/**
 * 상세 정보 항목
 */
function InfoField({
                       label,
                       children,
                   }: {
    label: string;
    children: React.ReactNode;
}) {

    return (
        <div className="min-w-0 border-b border-slate-100 py-4">

            <dt className="mb-2 text-sm font-medium text-slate-500">
                {label}
            </dt>

            <dd className="break-all text-sm font-medium text-slate-800">
                {children}
            </dd>

        </div>
    );
}

/**
 * 메뉴 상세 정보 영역
 */
export default function MenuInfo({
                                     menu,
                                     menus,
                                     loading,
                                     disabled,
                                     canUpdate,
                                     canUpdateStatus,
                                     onEdit,
                                 }: MenuInfoProps) {

    const hierarchy = menu
        ? getMenuHierarchy(menu, menus)
        : [];

    const MenuIcon = getMenuIcon(
        menu?.menu_icon ?? null
    );

    const parentMenu =
        hierarchy.length > 1
            ? hierarchy[hierarchy.length - 2]
            : null;

    const canEdit =
        canUpdate ||
        (
            canUpdateStatus &&
            !menu?.is_protected
        );

    return (
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white">

            <div className="flex items-center justify-between border-b border-slate-200 p-5">

                <h2 className="text-lg font-semibold text-slate-800">
                    메뉴 상세 정보
                </h2>

                {menu && canEdit && (
                    <button
                        type="button"
                        disabled={disabled || loading}
                        onClick={onEdit}
                        className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                        <Pencil size={15} />
                        정보 수정
                    </button>
                )}

            </div>

            {loading ? (

                <div className="flex min-h-[480px] items-center justify-center text-sm text-slate-500">
                    메뉴 정보를 불러오는 중입니다.
                </div>

            ) : !menu ? (

                <div className="flex min-h-[480px] flex-col items-center justify-center gap-3 text-slate-400">

                    <FolderTree size={42} />

                    <p className="text-sm">
                        좌측 목록에서 메뉴를 선택해 주세요.
                    </p>

                </div>

            ) : (

                <div className="p-6">

                    <div className="mb-5 flex items-center gap-4">

                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                            <MenuIcon size={28} />
                        </div>

                        <div className="min-w-0">

                            <h3 className="break-all text-xl font-semibold text-slate-800">
                                {menu.menu_name}
                            </h3>

                            <p className="mt-1 text-sm text-slate-500">
                                {menu.menu_code}
                            </p>

                        </div>

                        {menu.is_protected && (
                            <span className="ml-auto flex shrink-0 items-center gap-1.5 text-sm text-slate-500">
                                <ShieldCheck size={17} />
                                시스템 보호
                            </span>
                        )}

                    </div>

                    <div className="mb-3 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">

                        {hierarchy
                            .map((item) => item.menu_name)
                            .join(" / ")}

                    </div>

                    <dl className="grid grid-cols-2 gap-x-8">

                        <InfoField label="메뉴 코드">
                            {menu.menu_code}
                        </InfoField>

                        <InfoField label="메뉴명">
                            {menu.menu_name}
                        </InfoField>

                        <InfoField label="Depth">
                            {hierarchy.length}
                        </InfoField>

                        <InfoField label="상위 메뉴">
                            {parentMenu?.menu_name ?? "-"}
                        </InfoField>

                        <InfoField label="메뉴 경로">
                            {menu.menu_path ?? "-"}
                        </InfoField>

                        <InfoField label="메뉴 아이콘">

                            <span className="flex items-center gap-2">

                                <MenuIcon size={17} />

                                {menu.menu_icon ?? "기본 아이콘"}

                            </span>

                        </InfoField>

                        <InfoField label="정렬 순서">
                            {menu.sort_order}
                        </InfoField>

                        <InfoField label="사용 상태">

                            <span
                                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                                    menu.use_yn === "Y"
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-slate-100 text-slate-500"
                                }`}
                            >
                                {menu.use_yn === "Y"
                                    ? "활성"
                                    : "비활성"}
                            </span>

                        </InfoField>

                        <InfoField label="실제 사용 가능 여부">

                            {menu.is_available
                                ? "사용 가능"
                                : "사용 불가"}

                        </InfoField>

                        <InfoField label="하위 메뉴 수">

                            {
                                menus.filter(
                                    (item) =>
                                        item.parent_menu_id ===
                                        menu.menu_id
                                ).length
                            }개

                        </InfoField>

                    </dl>

                    {menu.use_yn === "Y" &&
                        !menu.is_available && (
                            <p className="mt-5 rounded-lg bg-amber-50 p-3 text-sm text-amber-700">
                                상위 메뉴가 비활성화되어 현재 메뉴에 접근할 수 없습니다.
                            </p>
                        )}

                    {menu.is_protected && (
                        <p className="mt-5 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                            시스템 보호 대상 메뉴입니다. 비활성화 및 상위 계층 변경이 제한됩니다.
                        </p>
                    )}

                </div>

            )}

        </section>
    );
}