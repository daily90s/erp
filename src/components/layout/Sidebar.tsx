"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
    ChevronDown,
} from "lucide-react";

import {
    useAuth,
} from "@/components/providers/AuthProvider";

import {
    getMenuIcon,
} from "@/lib/menus/icons";

import type {
    SidebarMenu,
} from "@/features/permissions/effective/types";

/**
 * 현재 URL과 메뉴 경로가 일치하는지 확인합니다.
 *
 * 하위 경로도 해당 메뉴에 포함합니다.
 */
function isMenuActive(
    pathname: string,
    href: string | null
): boolean {

    if (!href) {
        return false;
    }

    return href === "/"
        ? pathname === "/"
        : pathname === href ||
        pathname.startsWith(`${href}/`);
}

/**
 * 현재 페이지가 해당 메뉴 또는
 * 하위 메뉴에 포함되어 있는지 확인합니다.
 */
function containsActiveMenu(
    menu: SidebarMenu,
    pathname: string
): boolean {

    return (
        isMenuActive(pathname, menu.menuPath) ||
        menu.children.some((child) =>
            containsActiveMenu(child, pathname)
        )
    );
}

/**
 * 메뉴별 CSS 클래스 반환
 *
 * 기존 사이드바 디자인을 유지합니다.
 */
function getMenuClassName(
    pathname: string,
    href: string | null
): string {

    const active =
        isMenuActive(pathname, href);

    return `flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
        active
            ? "bg-blue-600 text-white"
            : "text-slate-300 hover:bg-slate-700 hover:text-white"
    }`;
}

/**
 * 사이드바 메뉴 목록 컴포넌트
 *
 * - DB에서 조회한 메뉴 목록 출력
 * - 공통 메뉴 아이콘 사용
 * - 동일 계층에서 하나의 카테고리만 펼침
 * - 현재 페이지가 포함된 카테고리 자동 펼침
 * - 하위 메뉴 재귀 출력
 */
function SidebarMenuList({
                             menus,
                             pathname,
                             visible = true,
                         }: {
    menus: SidebarMenu[];
    pathname: string;
    visible?: boolean;
}) {

    /**
     * 사용자가 직접 변경한 카테고리 상태
     *
     * undefined: 현재 페이지 기준 자동 펼침
     * null: 모든 카테고리 접힘
     * number: 해당 메뉴 ID의 카테고리 펼침
     */
    const [selectedMenuId, setSelectedMenuId] =
        useState<number | null | undefined>(
            undefined
        );

    /**
     * 현재 페이지가 포함된 카테고리 조회
     */
    const activeCategoryId =
        menus.find(
            (menu) =>
                menu.children.length > 0 &&
                containsActiveMenu(menu, pathname)
        )?.menuId ?? null;

    /**
     * 현재 펼쳐진 카테고리 결정
     */
    const openCategoryId =
        selectedMenuId === undefined
            ? activeCategoryId
            : selectedMenuId;

    /**
     * 카테고리 펼침 / 접힘
     */
    function toggleCategory(
        menuId: number
    ) {

        setSelectedMenuId(
            openCategoryId === menuId
                ? null
                : menuId
        );
    }

    return (
        <>
            {menus.map((menu) => {

                /**
                 * 공통 메뉴 아이콘 조회
                 */
                const MenuIcon =
                    getMenuIcon(menu.menuIcon);

                const hasChildren =
                    menu.children.length > 0;

                const isOpen =
                    openCategoryId === menu.menuId;

                /**
                 * 하위 메뉴가 없는 일반 화면 메뉴
                 */
                if (!hasChildren) {

                    if (!menu.menuPath) {
                        return null;
                    }

                    return (
                        <Link
                            key={menu.menuId}
                            href={menu.menuPath}
                            className={getMenuClassName(
                                pathname,
                                menu.menuPath
                            )}
                            tabIndex={visible ? 0 : -1}
                            aria-hidden={!visible}
                        >

                            <MenuIcon size={18} />

                            <span>
                                {menu.menuName}
                            </span>

                        </Link>
                    );
                }

                /**
                 * 하위 메뉴가 존재하는 카테고리
                 */
                return (
                    <div key={menu.menuId}>

                        {/* 카테고리 버튼 */}

                        <div className="flex items-center">

                            {menu.menuPath ? (
                                <>

                                    {/* 자체 화면 경로가 있는 상위 메뉴 */}

                                    <Link
                                        href={menu.menuPath}
                                        className={`${getMenuClassName(
                                            pathname,
                                            menu.menuPath
                                        )} flex-1`}
                                        tabIndex={visible ? 0 : -1}
                                    >

                                        <MenuIcon size={18} />

                                        <span>
                                            {menu.menuName}
                                        </span>

                                    </Link>

                                    {/* 하위 메뉴 펼침 버튼 */}

                                    <button
                                        type="button"
                                        onClick={() =>
                                            toggleCategory(
                                                menu.menuId
                                            )
                                        }
                                        aria-label={`${menu.menuName} 하위 메뉴`}
                                        aria-expanded={isOpen}
                                        aria-controls={`sidebar-${menu.menuId}`}
                                        tabIndex={visible ? 0 : -1}
                                        className="rounded-lg p-3 text-slate-300 transition-colors hover:bg-slate-700 hover:text-white"
                                    >

                                        <ChevronDown
                                            size={16}
                                            className={`transition-transform duration-300 ${
                                                isOpen
                                                    ? "rotate-180"
                                                    : ""
                                            }`}
                                        />

                                    </button>

                                </>
                            ) : (

                                <button
                                    type="button"
                                    onClick={() =>
                                        toggleCategory(
                                            menu.menuId
                                        )
                                    }
                                    aria-expanded={isOpen}
                                    aria-controls={`sidebar-${menu.menuId}`}
                                    tabIndex={visible ? 0 : -1}
                                    className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-medium text-slate-300 transition-colors hover:bg-slate-700 hover:text-white"
                                >

                                    <MenuIcon size={18} />

                                    <span className="flex-1">
                                        {menu.menuName}
                                    </span>

                                    <ChevronDown
                                        size={16}
                                        className={`transition-transform duration-300 ${
                                            isOpen
                                                ? "rotate-180"
                                                : ""
                                        }`}
                                    />

                                </button>

                            )}

                        </div>

                        {/* 하위 메뉴 슬라이드 영역 */}

                        <div
                            id={`sidebar-${menu.menuId}`}
                            aria-hidden={!visible || !isOpen}
                            className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
                                isOpen
                                    ? "grid-rows-[1fr]"
                                    : "grid-rows-[0fr]"
                            }`}
                        >

                            <div className="min-h-0 overflow-hidden">

                                <div className="flex flex-col gap-1 pb-2 pl-4">

                                    {/* 하위 메뉴 재귀 출력 */}

                                    <SidebarMenuList
                                        menus={menu.children}
                                        pathname={pathname}
                                        visible={visible && isOpen}
                                    />

                                </div>

                            </div>

                        </div>

                    </div>
                );
            })}
        </>
    );
}

/**
 * ERP 공통 사이드바
 *
 * - AuthProvider의 사용자별 메뉴 계층 정보 사용
 * - 접근 가능한 메뉴만 출력
 * - DB 메뉴명, 아이콘, 계층 및 정렬 순서 반영
 * - 공통 메뉴 아이콘 모듈 사용
 * - 기존 아코디언 및 메뉴 강조 디자인 유지
 */
export default function Sidebar() {

    const pathname = usePathname();

    const {
        user,
        loading,
    } = useAuth();

    return (
        <aside className="min-h-screen w-[230px] shrink-0 bg-slate-800 text-white">

            {/* ERP 로고 */}

            <div className="flex h-16 items-center border-b border-slate-700 px-6">

                <h1 className="text-2xl font-bold">
                    ERP
                </h1>

            </div>

            {/* 사용자별 접근 가능 메뉴 */}

            <nav className="flex flex-col gap-1 p-3">

                {!loading && user && (

                    <SidebarMenuList
                        key={pathname}
                        menus={user.sidebarMenus}
                        pathname={pathname}
                    />

                )}

            </nav>

        </aside>
    );
}