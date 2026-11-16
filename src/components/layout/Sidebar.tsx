"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * ERP 공통 사이드바
 *
 * 각 업무 화면으로 이동할 수 있는 메뉴를 표시합니다.
 * 현재 접속한 메뉴는 배경색으로 강조합니다.
 */
export default function Sidebar() {
    const pathname = usePathname();

    /**
     * 메뉴별 CSS 클래스 반환
     *
     * @param href - 메뉴 이동 경로
     * @returns 현재 경로에 따른 메뉴 스타일
     */
    const getMenuClassName = (href: string) => {
        const isActive =
            href === "/"
                ? pathname === "/"
                : pathname === href || pathname.startsWith(`${href}/`);

        return `rounded px-4 py-3 ${
            isActive
                ? "bg-blue-600 text-white"
                : "hover:bg-slate-700"
        }`;
    };

    return (
        <aside className="w-[230px] min-h-screen shrink-0 bg-slate-800 text-white">

            {/* ERP 로고 */}
            <div className="flex h-16 items-center border-b border-slate-700 px-6">
                <h1 className="text-2xl font-bold">ERP</h1>
            </div>

            {/* 업무 메뉴 */}
            <nav className="flex flex-col gap-1 p-3">
                <Link href="/" className={getMenuClassName("/")}>
                    홈
                </Link>

                <Link
                    href="/departments"
                    className={getMenuClassName("/departments")}
                >
                    부서 관리
                </Link>

                <Link
                    href="/employees"
                    className={getMenuClassName("/employees")}
                >
                    사원 관리
                </Link>
            </nav>
        </aside>
    );
}