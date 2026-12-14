"use client";

import {
    type ReactNode,
    useEffect,
} from "react";

import {
    notFound,
    usePathname,
    useRouter,
} from "next/navigation";

import {
    useAuth,
} from "@/components/providers/AuthProvider";

import {
    isAuthenticatedPagePath,
} from "@/lib/permissions/page-access-policy";

import type {
    SidebarMenu,
} from "@/features/permissions/effective/types";

/**
 * 페이지 접근 권한 검사 컴포넌트 Props
 */
interface PagePermissionGuardProps {
    children: ReactNode;
}

/**
 * 메뉴 경로 정규화
 */
function normalizePath(
    pathname: string
): string {
    return pathname.replace(/\/+$/, "") || "/";
}

/**
 * 사용자별 메뉴 계층에서
 * 현재 URL에 해당하는 메뉴 조회
 *
 * - AuthProvider 메뉴 정보 사용
 * - 메뉴 Depth 제한 없음
 * - 하위 메뉴 순차 탐색
 * - 접근 가능한 메뉴 경로만 검사
 */
function findMenuByPath(
    menus: SidebarMenu[],
    pathname: string
): SidebarMenu | null {

    const normalizedPath =
        normalizePath(pathname);

    const pendingMenus = [...menus];

    const visited = new Set<number>();

    while (pendingMenus.length > 0) {

        const menu = pendingMenus.pop();

        if (
            !menu ||
            visited.has(menu.menuId)
        ) {
            continue;
        }

        visited.add(menu.menuId);

        // 현재 메뉴 경로 확인
        if (
            menu.menuPath !== null &&
            normalizePath(menu.menuPath) ===
            normalizedPath
        ) {
            return menu;
        }

        // 하위 메뉴 탐색
        pendingMenus.push(
            ...menu.children
        );
    }

    return null;
}

/**
 * 클라이언트 공통 페이지 접근 제어
 *
 * - 로그인 사용자 및 메뉴 접근 권한 확인
 * - 로그인 인증 전용 페이지 접근 허용
 * - AuthProvider의 DB 기반 메뉴 정보 사용
 * - 권한 정보 로딩 중 업무 화면 표시 차단
 * - 권한 정보 변경 시 현재 페이지 재검사
 * - 접근 권한이 없는 경우 대시보드 이동
 * - 대시보드 접근 권한도 없는 경우 404 처리
 * - 비밀번호 변경 중 로그인 화면 이동 보류
 *
 * 로그인 인증 전용 페이지는 로그인 사용자라면
 * 별도의 메뉴 접근 권한 없이 접근할 수 있습니다.
 *
 * 로그인 화면 이동이 보류된 상태에서도
 * 인증되지 않은 사용자의 업무 화면은 표시하지 않습니다.
 *
 * 실제 업무 기능에 대한 보안 검사는
 * 서버에서 별도로 수행합니다.
 */
export default function PagePermissionGuard({
                                                children,
                                            }: PagePermissionGuardProps) {

    const pathname = usePathname();

    const router = useRouter();

    const {
        user,
        loading,
        hasMenu,
        isLoginRedirectDeferred,
    } = useAuth();

    const normalizedPath =
        normalizePath(pathname);

    /**
     * 로그인 인증 전용 페이지 여부 확인
     */
    const isAuthenticatedPage =
        isAuthenticatedPagePath(
            normalizedPath
        );

    /**
     * 현재 URL에 해당하는
     * 접근 가능한 메뉴 조회
     *
     * 로그인 인증 전용 페이지는
     * 별도의 메뉴 조회를 수행하지 않습니다.
     */
    const currentMenu =
        user && !isAuthenticatedPage
            ? findMenuByPath(
                user.sidebarMenus,
                normalizedPath
            )
            : null;

    /**
     * 현재 페이지 접근 권한 확인
     *
     * - 로그인 인증 전용 페이지: 로그인 사용자 접근 허용
     * - 일반 업무 페이지: 메뉴 접근 권한 확인
     */
    const canAccessPage =
        user !== null &&
        (
            isAuthenticatedPage ||
            (
                currentMenu !== null &&
                hasMenu(currentMenu.menuCode)
            )
        );

    /**
     * 대시보드 접근 권한 확인
     */
    const dashboardMenu = user
        ? findMenuByPath(
            user.sidebarMenus,
            "/"
        )
        : null;

    const canAccessDashboard =
        dashboardMenu?.menuCode ===
        "DASHBOARD" &&
        hasMenu("DASHBOARD");

    /**
     * 사용자 및 페이지 접근 권한 변경 감지
     */
    useEffect(() => {

        // 권한 정보 로딩 중에는 이동하지 않음
        if (loading) {
            return;
        }

        /**
         * 인증되지 않은 사용자
         *
         * 비밀번호 변경 요청 또는 완료 안내 중에는
         * AuthProvider의 로그인 화면 이동 정책을 따릅니다.
         *
         * 로그인 화면 이동만 보류하며,
         * 업무 화면 접근을 허용하는 것은 아닙니다.
         */
        if (!user) {

            if (!isLoginRedirectDeferred) {
                router.replace("/login");
            }

            return;
        }

        // 현재 페이지 접근 권한 보유
        if (canAccessPage) {
            return;
        }

        // 대시보드 접근 권한 보유
        if (
            canAccessDashboard &&
            normalizedPath !== "/"
        ) {
            router.replace("/");
        }

    }, [
        loading,
        user,
        canAccessPage,
        canAccessDashboard,
        normalizedPath,
        isLoginRedirectDeferred,
        router,
    ]);

    /**
     * 인증 및 권한 정보 확인 전
     * 업무 화면 표시 차단
     *
     * 로그인 화면 이동 보류 여부와 관계없이
     * 인증되지 않은 사용자의 업무 화면은 표시하지 않습니다.
     */
    if (loading || !user) {
        return null;
    }

    /**
     * 현재 페이지 접근 권한이 없는 경우
     */
    if (!canAccessPage) {

        // 대시보드 이동 전 업무 화면 표시 차단
        if (
            canAccessDashboard &&
            normalizedPath !== "/"
        ) {
            return null;
        }

        // 대시보드 접근 권한도 없는 경우
        notFound();
    }

    // 접근 권한 확인 후 업무 화면 표시
    return <>{children}</>;
}