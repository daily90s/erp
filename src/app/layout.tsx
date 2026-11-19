import type { Metadata } from "next";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";
import "./globals.css";
import "@/styles/common.css";

export const metadata: Metadata = {
    title: "ERP System",
    description: "ERP 관리 시스템",
};

/**
 * ERP 공통 레이아웃
 *
 * 왼쪽에는 사이드바를 배치하고,
 * 오른쪽에는 상단 헤더와 업무별 화면을 표시합니다.
 */
export default function RootLayout({
                                       children,
                                   }: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="ko">
        <body className="m-0">
        <div className="flex min-h-screen">

            {/* 왼쪽 공통 메뉴 */}
            <Sidebar />

            {/* 오른쪽 전체 영역 */}
            <div className="flex min-w-0 flex-1 flex-col">

                {/* 상단 공통 헤더 */}
                <Header />

                {/* 업무별 화면 */}
                <main className="min-w-0 flex-1 bg-slate-50 p-6">
                    {children}
                </main>

            </div>
        </div>
        </body>
        </html>
    );
}