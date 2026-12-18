"use client";

import { useRouter } from "next/navigation";
import { LogOut, UserRound } from "lucide-react";
import Button from "@/components/common/Button";
import NotificationCenter from "@/features/notifications/components/NotificationCenter";
import { clearNotificationSession } from "@/features/notifications/policy";
import { useAuth } from "@/components/providers/AuthProvider";
import { useWorkspace } from "@/features/workspace/context";
import { WORKSPACE_PROFILE_PATH } from "@/features/workspace/policy";


/**
 * ERP 공통 상단 헤더
 *
 * 업무 화면 상단에 실제 로그인 사용자와
 * 계정 관련 작업을 표시합니다.
 *
 * 사용자 정보 영역을 클릭하면
 * 로그인 사용자의 내 정보 업무 탭을 엽니다.
 */
export default function Header() {

    // 공통 인증 Context에서 현재 로그인 사용자 정보 조회
    const { user, loading } = useAuth();

    // 공통 업무 탭 Context에서 업무 탭 열기 기능 조회
    const { openTab } = useWorkspace();

    const router = useRouter();


    /**
     * 내 정보 업무 탭 열기
     *
     * 로그인 사용자 정보가 정상적으로 조회된 경우에만
     * 내 정보 업무 탭을 엽니다.
     *
     * 기존 내 정보 업무 탭이 존재하는 경우
     * 신규 탭을 생성하지 않고 기존 탭을 활성화합니다.
     */
    function handleMyAccount() {

        if (loading || !user) {
            return;
        }

        openTab({
            pathname: WORKSPACE_PROFILE_PATH,
        });
    }


    /**
     * 로그아웃 처리
     *
     * 서버에서 로그아웃 처리가 완료되면
     * 로그인 화면으로 이동합니다.
     *
     * 업무 화면 레이아웃이 제거되면서
     * 기존 업무 탭 상태도 함께 초기화됩니다.
     */
    async function handleLogout() {

        try {

            const response = await fetch(
                "/api/auth/logout",
                {
                    method: "POST",
                },
            );

            if (!response.ok) {

                throw new Error(
                    "로그아웃 요청 실패",
                );
            }

            // 다음 로그인에서는 최신 미읽음 알림을 다시 표시한다.
            if (user) {
                clearNotificationSession(user.userId);
            }

            router.replace("/login");
            router.refresh();

        } catch (error) {

            console.error(
                "로그아웃 오류:",
                error,
            );

            alert(
                "로그아웃 처리 중 오류가 발생했습니다.",
            );
        }
    }


    return (
        <header className="erp-header">

            {/* 사용자 정보 및 계정 관련 작업 */}
            <div className="erp-header-actions">

                {/* 사용자별 알림센터 및 실시간 Toast */}
                {user && <NotificationCenter key={user.userId} user={user} />}

                {/* 내 정보 탭을 여는 명확한 버튼 */}
                <button
                    type="button"
                    onClick={handleMyAccount}
                    disabled={loading || !user}
                    title="내 정보"
                    aria-label={user ? `${user.employeeName} 내 정보` : "내 정보"}
                    className="erp-header-profile"
                >
                    <span className="erp-header-profile-icon">
                        <UserRound size={17} aria-hidden="true" />
                    </span>

                    <span className="erp-header-profile-text">
                        <span className="erp-header-profile-name">
                            {loading
                                ? "사용자 정보 조회 중..."
                                : user?.employeeName ?? "사용자 정보 없음"}
                        </span>
                        <span className="erp-header-profile-label">
                            내 정보
                        </span>
                    </span>
                </button>

                {/* 계정 관련 작업 구분선 */}
                <span className="erp-header-divider" aria-hidden="true" />

                {/* 현재 로그인 세션 종료 */}
                <Button
                    variant="secondary"
                    className="erp-header-logout"
                    onClick={handleLogout}
                >
                    <LogOut size={17} aria-hidden="true" />
                    로그아웃
                </Button>
            </div>
        </header>
    );
}
