"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    House,
    Building2,
    Users,
    UserRound,
    ShieldCheck,
    ChevronDown,
    type LucideIcon,
} from "lucide-react";

/**
 * 사이드바 하위 메뉴 타입
 */
type SidebarMenuItem = {
    title: string;
    href: string;
    icon: LucideIcon;
};

/**
 * 사이드바 카테고리 타입
 */
type SidebarCategory = {
    id: string;
    title: string;
    icon: LucideIcon;
    items: SidebarMenuItem[];
};

/**
 * 업무별 카테고리 및 하위 메뉴
 *
 * 기존 페이지 경로는 변경하지 않습니다.
 */
const categories: SidebarCategory[] = [
    {
        id: "hr",
        title: "인사 관리",
        icon: Users,
        items: [
            {
                title: "사원 관리",
                href: "/employees",
                icon: UserRound,
            },
        ],
    },
    {
        id: "organization",
        title: "조직 관리",
        icon: Building2,
        items: [
            {
                title: "부서 관리",
                href: "/departments",
                icon: Building2,
            },
        ],
    },
    {
        id: "system",
        title: "시스템 관리",
        icon: ShieldCheck,
        items: [
            {
                title: "사용자 관리",
                href: "/users",
                icon: UserRound,
            },
            {
                title: "권한 관리",
                href: "/roles",
                icon: ShieldCheck,
            },
        ],
    },
];

/**
 * 현재 URL과 메뉴 경로가 일치하는지 확인합니다.
 *
 * 하위 경로도 해당 메뉴에 포함합니다.
 */
function isMenuActive(pathname: string, href: string) {
    return href === "/"
        ? pathname === "/"
        : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * 현재 페이지가 속한 카테고리를 반환합니다.
 */
function findCurrentCategory(pathname: string): string | null {
    const category = categories.find((category) =>
        category.items.some((item) =>
            isMenuActive(pathname, item.href)
        )
    );

    return category?.id ?? null;
}

/**
 * ERP 공통 사이드바
 *
 * - 기존 디자인 및 lucide-react 아이콘 유지
 * - 인사 / 조직 / 시스템 관리 카테고리 구분
 * - 카테고리 클릭 시 하위 메뉴 슬라이드
 * - 현재 페이지의 카테고리 자동 펼침
 * - 현재 선택된 메뉴 강조
 */
export default function Sidebar() {
    const pathname = usePathname();

    /**
     * 현재 펼쳐진 카테고리
     *
     * 최초 렌더링 시 현재 페이지의
     * 카테고리를 기본으로 펼칩니다.
     */
    const [openCategory, setOpenCategory] = useState<string | null>(
        () => findCurrentCategory(pathname)
    );

    /**
     * 페이지 이동 시 해당 카테고리를 펼칩니다.
     */
    useEffect(() => {
        setOpenCategory(findCurrentCategory(pathname));
    }, [pathname]);

    /**
     * 카테고리 펼침 / 접힘
     *
     * 한 번에 하나의 카테고리만 펼칩니다.
     */
    const toggleCategory = (categoryId: string) => {
        setOpenCategory((current) =>
            current === categoryId ? null : categoryId
        );
    };

    /**
     * 메뉴별 CSS 클래스 반환
     */
    const getMenuClassName = (href: string) => {
        const active = isMenuActive(pathname, href);

        return `flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
            active
                ? "bg-blue-600 text-white"
                : "text-slate-300 hover:bg-slate-700 hover:text-white"
        }`;
    };

    return (
        <aside className="min-h-screen w-[230px] shrink-0 bg-slate-800 text-white">

            {/* ERP 로고 */}
            <div className="flex h-16 items-center border-b border-slate-700 px-6">
                <h1 className="text-2xl font-bold">
                    ERP
                </h1>
            </div>

            {/* 업무 메뉴 */}
            <nav className="flex flex-col gap-1 p-3">

                {/* 홈 */}
                <Link href="/" className={getMenuClassName("/")}>
                    <House size={18} />
                    <span>대시보드</span>
                </Link>

                {/* 업무 카테고리 */}
                {categories.map((category) => {
                    const isOpen = openCategory === category.id;

                    const CategoryIcon = category.icon;

                    return (
                        <div key={category.id}>

                            {/* 카테고리 버튼 */}
                            <button
                                type="button"
                                onClick={() => toggleCategory(category.id)}
                                aria-expanded={isOpen}
                                aria-controls={`sidebar-${category.id}`}
                                className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-sm font-medium text-slate-300 transition-colors hover:bg-slate-700 hover:text-white"
                            >
                                <CategoryIcon size={18} />

                                <span className="flex-1">
                  {category.title}
                </span>

                                <ChevronDown
                                    size={16}
                                    className={`transition-transform duration-300 ${
                                        isOpen ? "rotate-180" : ""
                                    }`}
                                />
                            </button>

                            {/* 하위 메뉴 슬라이드 영역 */}
                            <div
                                id={`sidebar-${category.id}`}
                                className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
                                    isOpen
                                        ? "grid-rows-[1fr]"
                                        : "grid-rows-[0fr]"
                                }`}
                            >
                                <div className="min-h-0 overflow-hidden">

                                    <div className="flex flex-col gap-1 pb-2 pl-4">

                                        {category.items.map((item) => {
                                            const ItemIcon = item.icon;

                                            return (
                                                <Link
                                                    key={item.href}
                                                    href={item.href}
                                                    className={getMenuClassName(item.href)}
                                                    tabIndex={isOpen ? 0 : -1}
                                                    aria-hidden={!isOpen}
                                                >
                                                    <ItemIcon size={18} />
                                                    <span>{item.title}</span>
                                                </Link>
                                            );
                                        })}

                                    </div>

                                </div>
                            </div>

                        </div>
                    );
                })}

            </nav>
        </aside>
    );
}