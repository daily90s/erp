import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { EventProvider } from "@/components/providers/EventProvider";
import { verifyAccessToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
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
    // 1. 인증 쿠키 조회
    const cookieStore = await cookies();
    const token = cookieStore.get("access_token")?.value;

    // 2. 쿠키가 없으면 로그인 화면으로 이동
    if (!token) {
        redirect("/login");
    }

    // 3. JWT 서명 및 만료 시간 검증
    const payload = await verifyAccessToken(token);

    if (!payload) {
        redirect("/login");
    }

    // 4. DB에서 사용자 존재 및 활성화 상태 확인
    const user = await prisma.users.findUnique({
        where: {
            user_id: payload.userId,
        },
        select: {
            user_id: true,
            is_active: true,
        },
    });

    if (!user || !user.is_active) {
        redirect("/login");
    }

    // 5. 인증된 사용자에게만 ERP 화면 표시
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