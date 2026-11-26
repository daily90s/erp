import type { Metadata } from "next";
import "./globals.css";
import "@/styles/common.css";

export const metadata: Metadata = {
    title: "ERP System",
    description: "ERP 관리 시스템",
};

/**
 * 전체 공통 레이아웃
 *
 * 모든 페이지에 공통 CSS를 적용합니다.
 *
 * 로그인 사용자 정보와 역할 정보는
 * (main)/layout.tsx의 AuthProvider에서 관리합니다.
 */
export default function RootLayout({
                                       children,
                                   }: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="ko">
        <body className="m-0">
        {children}
        </body>
        </html>
    );
}