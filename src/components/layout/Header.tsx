"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";

/**
 * ERP 공통 상단 헤더
 *
 * 업무 화면 상단에 시스템 정보와
 * 실제 로그인 사용자 정보를 표시합니다.
 *
 * 사용자 정보 영역을 클릭하면
 * 로그인 사용자의 내 정보 화면으로 이동합니다.
 */
export default function Header() {
    // 공통 인증 Context에서 현재 로그인 사용자 정보 조회
    const { user, loading } = useAuth();

    const router = useRouter();

    /**
     * 내 정보 화면 이동
     *
     * 로그인 사용자 정보가 정상적으로 조회된 경우에만
     * 내 정보 화면으로 이동합니다.
     */
    function handleMyAccount() {
        if (loading || !user) {
            return;
        }

        router.push("/profile");
    }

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

                {/* 내 정보 화면 이동 버튼 */}
                <button
                    type="button"
                    onClick={handleMyAccount}
                    disabled={loading || !user}
                    title="내 정보"
                    className="flex items-center gap-3 rounded-md px-2 py-1 transition-colors hover:bg-slate-100 disabled:cursor-default disabled:hover:bg-transparent"
                >
                    {/* 현재 로그인 사용자 이름 */}
                    <span>
                        {loading
                            ? "사용자 정보 조회 중..."
                            : user?.employeeName ?? "사용자 정보 없음"}
                    </span>

                    {/* 현재 로그인 사용자 프로필 아이콘 */}
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-700">
                        {user?.employeeName?.charAt(0) ?? "?"}
                    </div>
                </button>

                {/* 로그아웃 버튼 */}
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