"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * 로그인 사용자 정보
 */
interface CurrentUser {
    userId: number;
    loginId: string;
    employeeId: number;
    employeeName: string;
}

/**
 * ERP 공통 상단 헤더
 *
 * 업무 화면 상단에 시스템 정보와
 * 실제 로그인 사용자 정보를 표시합니다.
 */
export default function Header() {
    const [user, setUser] = useState<CurrentUser | null>(null);

    /**
     * 현재 로그인 사용자 정보 조회
     */
    useEffect(() => {
        const controller = new AbortController();

        async function fetchCurrentUser() {
            try {
                const response = await fetch("/api/auth/current-user", {
                    method: "GET",
                    credentials: "same-origin",
                    cache: "no-store",
                    signal: controller.signal,
                });

                if (!response.ok) {
                    return;
                }

                const result = await response.json();

                if (result.success) {
                    setUser(result.data);
                }
            } catch (error) {
                if (!controller.signal.aborted) {
                    console.error("사용자 정보 조회 오류:", error);
                }
            }
        }

        fetchCurrentUser();

        return () => controller.abort();
    },
        []);


    const router = useRouter();

    /**
     * 로그아웃 처리
     */
    async function handleLogout() {
        try {
            const response = await fetch("/api/auth/logout", {
                method: "POST",
            });

            if (!response.ok) {
                throw new Error("로그아웃 요청 실패");
            }

            router.replace("/login");
            router.refresh();
        } catch (error) {
            console.error("로그아웃 오류:", error);
            alert("로그아웃 처리 중 오류가 발생했습니다.");
        }
    }

    return (
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6">
            {/* 현재 시스템 이름 */}
            <div className="text-lg font-semibold text-slate-800">
                ERP 관리 시스템
            </div>

            {/* 사용자 정보 영역 */}
            <div className="flex items-center gap-3 text-sm text-slate-600">
                <span>{user?.employeeName ?? "사용자 정보 조회 중..."}</span>

                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-700">
                    {user?.employeeName?.charAt(0) ?? "?"}
                </div>

                <button
                    type="button"
                    onClick={handleLogout}
                    className="ml-2 rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-100"
                >
                    로그아웃
                </button>
            </div>
        </header>
    );
}

