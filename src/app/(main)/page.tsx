"use client";

import { useAuth } from "@/components/providers/AuthProvider";

import DashboardGreeting
    from "@/features/dashboard/components/DashboardGreeting";

import FavoriteMenuPanel
    from "@/features/favorite-menus/components/FavoriteMenuPanel";

import TodaySchedulePanel
    from "@/features/dashboard/components/TodaySchedulePanel";

import SystemStatusPanel
    from "@/features/dashboard/components/SystemStatusPanel";

// 홈 관련 패널의 스타일을 한 번에 불러온다.
import "@/styles/dashboard.css";

/**
 * 홈 화면
 */
export default function Home() {
    // 로그인 사용자 정보 및 상세 기능 권한 조회
    const { user, loading, hasPermission } = useAuth();

    // 인증 확인 중이거나 로그인 사용자가 없으면 홈 콘텐츠를 표시하지 않는다.
    if (loading || !user) {
        return null;
    }

    return (
        <div className="home-dashboard">
            {/* 홈 상단 날짜 및 사용자 기본 정보 */}
            <DashboardGreeting user={user} />

            {/* 사용자별 빠른 메뉴 (로그인 사용자 변경 시 상태 초기화) */}
            <FavoriteMenuPanel
                key={"favorites-" + user.userId}
                user={user}
            />

            {/* 사용자 권한에 따른 오늘의 일정 */}
            <TodaySchedulePanel
                key={"today-" + user.userId}
                user={user}
            />

            {/* 시스템 상태 조회 권한 보유자에게만 표시 (API에서도 동일한 권한 검증) */}
            {hasPermission("DASHBOARD_SYSTEM_STATUS_READ") && (
                <SystemStatusPanel key={"status-" + user.userId} />
            )}
        </div>
    );
}
