"use client";

import { ReactNode, useEffect } from "react";
import {
    notFound,
    usePathname,
    useRouter,
} from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { getMenuCodeByPath } from "@/lib/menu-path";

/**
 * 페이지 접근 권한 검사 컴포넌트 Props
 */
interface PagePermissionGuardProps {
    children: ReactNode;
}

/**
 * 클라이언트 공통 페이지 접근 제어
 *
 * - 현재 URL에 해당하는 메뉴 코드 조회
 * - 로그인 사용자 및 메뉴 접근 권한 확인
 * - 권한 정보 로딩 중 업무 화면 표시 차단
 * - 접근 권한 변경 시 현재 페이지 재검사
 * - 접근 권한이 없는 경우 대시보드 이동
 * - 대시보드 접근 권한도 없는 경우 404 처리
 * - 동일 페이지 반복 새로고침 방지
 *
 * 실제 업무 기능에 대한 보안 검사는 서버에서 별도로 수행합니다.
 */
export default function PagePermissionGuard({
                                                children,
                                            }: PagePermissionGuardProps) {

    const pathname = usePathname();
    const router = useRouter();

    const { user, loading, hasMenu } = useAuth();

    // 현재 URL에 해당하는 메뉴 코드 조회
    const menuCode = getMenuCodeByPath(pathname);

    // 현재 페이지 접근 권한 확인
    const canAccessPage =
        menuCode !== null && hasMenu(menuCode);

    // 대시보드 접근 권한 확인
    const canAccessDashboard = hasMenu("DASHBOARD");

    /**
     * 사용자 및 페이지 접근 권한 변경 감지
     */
    useEffect(() => {

        // 권한 정보 로딩 중에는 이동하지 않음
        if (loading) {
            return;
        }

        // 인증되지 않은 사용자
        if (!user) {
            router.replace("/login");
            return;
        }

        // 등록되지 않은 메뉴 경로
        if (menuCode === null) {
            return;
        }

        // 현재 페이지 접근 권한 보유
        if (canAccessPage) {
            return;
        }

        // 대시보드 접근 권한 보유
        if (canAccessDashboard && pathname !== "/") {
            router.replace("/");
        }

    }, [
        loading,
        user,
        menuCode,
        canAccessPage,
        canAccessDashboard,
        pathname,
        router,
    ]);

    // 인증 및 권한 정보 확인 전 업무 화면 표시 차단
    if (loading || !user) {
        return null;
    }

    // 등록되지 않은 메뉴 경로는 404 처리
    if (menuCode === null) {
        notFound();
    }

    // 현재 페이지 접근 권한이 없는 경우
    if (!canAccessPage) {

        // 대시보드 이동 전 업무 화면 표시 차단
        if (canAccessDashboard && pathname !== "/") {
            return null;
        }

        // 대시보드 접근 권한도 없는 경우 404 처리
        notFound();
    }

    // 접근 권한이 확인된 경우 업무 화면 표시
    return <>{children}</>;
}