"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    House,
    Building2,
    Users,
    UserRound,
    ShieldCheck,
} from "lucide-react";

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

        return `flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
            isActive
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
                <Link
                    href="/"
                    className={getMenuClassName("/")}
                >
                    <House size={18} />
                    <span>홈</span>
                </Link>

                {/* 부서 관리 */}
                <Link
                    href="/departments"
                    className={getMenuClassName("/departments")}
                >
                    <Building2 size={18} />
                    <span>부서 관리</span>
                </Link>

                {/* 사원 관리 */}
                <Link
                    href="/employees"
                    className={getMenuClassName("/employees")}
                >
                    <Users size={18} />
                    <span>사원 관리</span>
                </Link>

                {/* 사용자 관리 */}
                <Link
                    href="/users"
                    className={getMenuClassName("/users")}
                >
                    <UserRound size={18} />
                    <span>사용자 관리</span>
                </Link>

                {/* 권한 관리 */}
                <Link
                    href="/roles"
                    className={getMenuClassName("/roles")}
                >
                    <ShieldCheck size={18} />
                    <span>권한 관리</span>
                </Link>

            </nav>
        </aside>
    );
}