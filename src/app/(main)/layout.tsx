import {
    CommonCodeProvider,
} from "@/features/common-codes/CommonCodeProvider";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";

import { AuthProvider } from "@/components/providers/AuthProvider";
import { EventProvider } from "@/components/providers/EventProvider";
import { WorkspaceProvider } from "@/components/providers/WorkspaceProvider";

import WorkspaceTabs from "@/components/workspace/WorkspaceTabs";
import WorkspaceContent from "@/components/workspace/WorkspaceContent";

import { getAuthenticatedUser } from "@/lib/auth/api-auth";

import PagePermissionGuard from "@/components/auth/PagePermissionGuard";


/**
 * ERP 업무 화면 공통 레이아웃
 *
 * 로그인 인증을 확인한 후
 * Sidebar, Header 및 업무 화면을 표시합니다.
 *
 * 공통 업무 탭을 통해 여러 업무 화면을
 * 동시에 열고 관리할 수 있습니다.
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


    /**
     * 2. 인증되지 않은 사용자는 로그인 화면으로 이동
     */
    if (!user) {
        redirect("/login");
    }


    /**
     * 3. 인증된 사용자에게만 ERP 화면 표시
     *
     * EventProvider:
     * Redis Pub/Sub 및 SSE 기반 실시간 이벤트 관리
     *
     * AuthProvider:
     * 로그인 사용자 및 접근 권한 정보 관리
     *
     * WorkspaceProvider:
     * 업무 탭 목록, 활성 상태 및 화면 이동 관리
     */
    return (

        <EventProvider>

            <AuthProvider>
                {/* 업무 화면에서 공통코드 목록 및 표시 명칭 공유 */}
                <CommonCodeProvider>

                    {/*
                        WorkspaceProvider 내부에서
                        useSearchParams를 사용하므로
                        Suspense 경계를 적용합니다.
                    */}

                    <Suspense
                        fallback={
                            <div className="erp-layout-preparing">

                                업무 화면을 준비하고 있습니다.

                            </div>
                        }
                    >

                        <WorkspaceProvider>

                            <div className="erp-layout">

                                {/* 왼쪽 공통 메뉴 */}

                                <Sidebar />


                                {/* 오른쪽 전체 영역 */}

                                <div className="erp-layout-main">

                                    {/* 상단 공통 헤더 */}

                                    <Header />


                                    {/* 공통 업무 탭 목록 */}

                                    <WorkspaceTabs />


                                    {/* 업무별 화면 영역 */}

                                    <main className="erp-layout-content">

                                        {/*
                                            공통 업무 화면 관리

                                            활성 업무 화면만 표시하며
                                            비활성 업무 화면의 컴포넌트
                                            인스턴스와 상태를 유지합니다.
                                        */}

                                        <WorkspaceContent>

                                            {/*
                                                업무 탭으로 관리하지 않는
                                                경로의 기존 접근 권한 검사

                                                전체 업무 탭을 감싸지 않고
                                                예외 경로의 children에만
                                                기존 Guard를 적용합니다.
                                            */}

                                            <PagePermissionGuard>

                                                {children}

                                            </PagePermissionGuard>

                                        </WorkspaceContent>

                                    </main>

                                </div>

                            </div>

                        </WorkspaceProvider>

                    </Suspense>

                </CommonCodeProvider>
            </AuthProvider>

        </EventProvider>
    );
}
