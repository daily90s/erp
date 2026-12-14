import { redirect } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";
import { AuthProvider } from "@/components/providers/AuthProvider";
import { EventProvider } from "@/components/providers/EventProvider";
import { getAuthenticatedUser } from "@/lib/auth/api-auth";
import PagePermissionGuard from "@/components/auth/PagePermissionGuard";

/**
 * ERP 업무 화면 공통 레이아웃
 *
 * 로그인 인증을 확인한 후
 * Sidebar, Header 및 업무 화면을 표시합니다.
 */
export default async function MainLayout({
                                             children,
                                         }: Readonly<{
    children: React.ReactNode;
}>) {
    /**
     * 1. 공통 사용자 인증 검사
     *
     * - 인증 쿠키 존재 여부 확인
     * - JWT 서명 및 만료 시간 검증
     * - DB 사용자 존재 여부 확인
     * - 사용자 활성 상태 확인
     * - JWT와 DB의 인증 버전 일치 여부 확인
     */
    const user = await getAuthenticatedUser();

    // 2. 인증되지 않은 사용자는 로그인 화면으로 이동
    if (!user) {
        redirect("/login");
    }

    // 3. 인증된 사용자에게만 ERP 화면 표시
    return (
        <EventProvider>
            <AuthProvider>
                <div className="flex min-h-screen">
                    {/* 왼쪽 공통 메뉴 */}
                    <Sidebar />

                    {/* 오른쪽 전체 영역 */}
                    <div className="flex min-w-0 flex-1 flex-col">
                        {/* 상단 공통 헤더 */}
                        <Header />

                        {/* 업무별 화면 */}
                        <main className="min-w-0 flex-1 bg-slate-50 p-6">
                            <PagePermissionGuard>
                                {children}
                            </PagePermissionGuard>
                        </main>
                    </div>
                </div>
            </AuthProvider>
        </EventProvider>
    );
}