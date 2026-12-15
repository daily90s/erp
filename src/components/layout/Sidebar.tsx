"use client";

import { useState } from "react";

import {
    usePathname,
    useRouter,
} from "next/navigation";

import {
    ChevronDown,
} from "lucide-react";

import {
    useAuth,
} from "@/components/providers/AuthProvider";

import {
    useWorkspace,
} from "@/features/workspace/context";

import {
    hasWorkspacePage,
} from "@/features/workspace/registry";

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
    href: string | null,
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
    pathname: string,
): boolean {

    return (
        isMenuActive(pathname, menu.menuPath) ||
        menu.children.some((child) =>
            containsActiveMenu(child, pathname),
        )
    );
}


/**
 * 최초 페이지 접근 시 펼칠 카테고리 조회
 *
 * 현재 페이지가 포함된 모든 상위 카테고리를
 * 재귀적으로 탐색하여 펼침 상태를 구성합니다.
 */
function getInitialExpandedMenuIds(
    menus: SidebarMenu[],
    pathname: string,
): Set<number> {

    const expandedMenuIds = new Set<number>();

    function collectExpandedMenus(
        items: SidebarMenu[],
    ) {

        for (const menu of items) {

            if (menu.children.length === 0) {
                continue;
            }

            if (containsActiveMenu(menu, pathname)) {

                expandedMenuIds.add(menu.menuId);

                collectExpandedMenus(
                    menu.children,
                );
            }
        }
    }

    collectExpandedMenus(menus);

    return expandedMenuIds;
}


/**
 * 메뉴별 CSS 클래스 반환
 *
 * 기존 사이드바 디자인을 유지합니다.
 */
function getMenuClassName(
    pathname: string,
    href: string | null,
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
 * 사이드바 메뉴 목록 컴포넌트 Props
 */
interface SidebarMenuListProps {

    // 현재 계층의 메뉴 목록
    menus: SidebarMenu[];

    // 현재 브라우저 경로
    pathname: string;

    // 펼쳐진 전체 카테고리 ID 목록
    expandedMenuIds: ReadonlySet<number>;

    // 카테고리 펼침 및 접힘 처리
    onToggleCategory: (
        menuId: number,
    ) => void;

    // 업무 탭 열기 및 활성화 처리
    onOpenMenu: (
        pathname: string,
    ) => void;

    // 현재 메뉴 계층 표시 여부
    visible?: boolean;
}


/**
 * 사이드바 메뉴 목록 컴포넌트
 *
 * - DB에서 조회한 메뉴 목록 출력
 * - 공통 메뉴 아이콘 사용
 * - 여러 카테고리 동시 펼침 허용
 * - 카테고리별 독립적인 토글 처리
 * - 업무 탭 열기 및 활성화
 * - 하위 메뉴 재귀 출력
 *
 * 펼침 상태는 상위 컴포넌트에서 관리하므로
 * 업무 탭 및 URL이 변경되어도 유지됩니다.
 */
function SidebarMenuList({
                             menus,
                             pathname,
                             expandedMenuIds,
                             onToggleCategory,
                             onOpenMenu,
                             visible = true,
                         }: SidebarMenuListProps) {

    return (

        <>

            {menus.map((menu) => {

                /**
                 * 공통 메뉴 아이콘 조회
                 */
                const MenuIcon =
                    getMenuIcon(menu.menuIcon);

                const menuPath =
                    menu.menuPath;

                const hasChildren =
                    menu.children.length > 0;

                /**
                 * 현재 카테고리 펼침 여부
                 */
                const isOpen =
                    expandedMenuIds.has(
                        menu.menuId,
                    );


                /**
                 * 하위 메뉴가 없는 일반 화면 메뉴
                 *
                 * 기존 업무 탭이 존재하면 활성화하고,
                 * 존재하지 않으면 신규 업무 탭을 엽니다.
                 */
                if (!hasChildren) {

                    if (!menuPath) {
                        return null;
                    }

                    return (

                        <button
                            key={menu.menuId}
                            type="button"
                            onClick={() =>
                                onOpenMenu(menuPath)
                            }
                            className={`${getMenuClassName(
                                pathname,
                                menuPath,
                            )} w-full text-left`}
                            tabIndex={visible ? 0 : -1}
                            aria-hidden={!visible}
                            aria-current={
                                isMenuActive(
                                    pathname,
                                    menuPath,
                                )
                                    ? "page"
                                    : undefined
                            }
                        >

                            <MenuIcon size={18} />

                            <span>
                                {menu.menuName}
                            </span>

                        </button>
                    );
                }


                /**
                 * 하위 메뉴가 존재하는 카테고리
                 */
                return (

                    <div key={menu.menuId}>

                        {/* 카테고리 버튼 영역 */}

                        <div className="flex items-center">

                            {menuPath ? (

                                <>

                                    {/* 자체 화면 경로가 있는 상위 메뉴 */}

                                    <button
                                        type="button"
                                        onClick={() =>
                                            onOpenMenu(
                                                menuPath,
                                            )
                                        }
                                        className={`${getMenuClassName(
                                            pathname,
                                            menuPath,
                                        )} min-w-0 flex-1 text-left`}
                                        tabIndex={
                                            visible ? 0 : -1
                                        }
                                        aria-current={
                                            isMenuActive(
                                                pathname,
                                                menuPath,
                                            )
                                                ? "page"
                                                : undefined
                                        }
                                    >

                                        <MenuIcon size={18} />

                                        <span>
                                            {menu.menuName}
                                        </span>

                                    </button>


                                    {/* 하위 메뉴 개별 토글 버튼 */}

                                    <button
                                        type="button"
                                        onClick={() =>
                                            onToggleCategory(
                                                menu.menuId,
                                            )
                                        }
                                        aria-label={`${menu.menuName} 하위 메뉴`}
                                        aria-expanded={isOpen}
                                        aria-controls={`sidebar-${menu.menuId}`}
                                        tabIndex={
                                            visible ? 0 : -1
                                        }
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

                                /**
                                 * 자체 화면 경로가 없는 카테고리
                                 *
                                 * 업무 탭을 열지 않고
                                 * 해당 카테고리만 토글합니다.
                                 */
                                <button
                                    type="button"
                                    onClick={() =>
                                        onToggleCategory(
                                            menu.menuId,
                                        )
                                    }
                                    aria-expanded={isOpen}
                                    aria-controls={`sidebar-${menu.menuId}`}
                                    tabIndex={
                                        visible ? 0 : -1
                                    }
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
                            inert={!visible || !isOpen}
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
                                        expandedMenuIds={
                                            expandedMenuIds
                                        }
                                        onToggleCategory={
                                            onToggleCategory
                                        }
                                        onOpenMenu={
                                            onOpenMenu
                                        }
                                        visible={
                                            visible && isOpen
                                        }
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
 * 사용자별 사이드바 메뉴 영역
 *
 * 인증된 사용자의 메뉴 펼침 상태를 관리합니다.
 *
 * URL 변경 및 업무 탭 전환과 관계없이
 * 기존 카테고리 펼침 상태를 유지합니다.
 */
function SidebarNavigation({
                               menus,
                               pathname,
                           }: {
    menus: SidebarMenu[];
    pathname: string;
}) {

    const { openTab } = useWorkspace();

    const router = useRouter();

    /**
     * 전체 카테고리 펼침 상태
     *
     * 최초 렌더링 시 현재 페이지가 포함된
     * 상위 카테고리를 자동으로 펼칩니다.
     *
     * 이후에는 사용자의 개별 토글 요청에
     * 따라서만 펼침 상태를 변경합니다.
     */
    const [
        expandedMenuIds,
        setExpandedMenuIds,
    ] = useState<Set<number>>(
        () =>
            getInitialExpandedMenuIds(
                menus,
                pathname,
            ),
    );


    /**
     * 카테고리 개별 펼침 및 접힘
     *
     * 이미 펼쳐진 카테고리는 접고,
     * 접혀 있는 카테고리는 펼칩니다.
     *
     * 다른 카테고리의 상태에는 영향을 주지 않습니다.
     */
    function toggleCategory(
        menuId: number,
    ) {

        setExpandedMenuIds((previous) => {

            // 기존 상태를 직접 변경하지 않고 복사
            const next =
                new Set(previous);

            if (next.has(menuId)) {

                next.delete(menuId);

            } else {

                next.add(menuId);
            }

            return next;
        });
    }


    /**
     * 업무 메뉴 선택 처리
     *
     * 업무 화면 Registry에 등록된 메뉴는
     * 공통 업무 탭으로 열거나 활성화합니다.
     *
     * Registry에 등록되지 않은 메뉴는
     * 기존 Next.js 라우팅 방식으로 이동합니다.
     *
     * 메뉴 펼침 상태는 변경하지 않습니다.
     */
    function handleOpenMenu(
        menuPath: string,
    ) {

        // 업무 탭으로 관리하는 화면
        if (hasWorkspacePage(menuPath)) {

            openTab({
                pathname: menuPath,
            });

            return;
        }

        // 업무 탭으로 관리하지 않는 기존 화면
        router.push(menuPath);
    }


    return (

        <SidebarMenuList
            menus={menus}
            pathname={pathname}
            expandedMenuIds={expandedMenuIds}
            onToggleCategory={toggleCategory}
            onOpenMenu={handleOpenMenu}
        />
    );
}


/**
 * ERP 공통 사이드바
 *
 * - AuthProvider의 사용자별 메뉴 계층 정보 사용
 * - 접근 가능한 메뉴만 출력
 * - DB 메뉴명, 아이콘, 계층 및 정렬 순서 반영
 * - 공통 메뉴 아이콘 모듈 사용
 * - 카테고리별 독립적인 펼침 및 접힘
 * - 업무 탭 열기 및 활성화 연동
 * - 기존 메뉴 강조 및 슬라이드 디자인 유지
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

                {user && (

                    <div
                        hidden={loading}
                        inert={loading}
                        className={
                            loading
                                ? "hidden"
                                : "flex flex-col gap-1"
                        }
                    >

                        <SidebarNavigation
                            key={user.userId}
                            menus={user.sidebarMenus}
                            pathname={pathname}
                        />

                    </div>

                )}

            </nav>

        </aside>
    );
}