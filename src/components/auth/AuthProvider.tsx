"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";

import { useRouter } from "next/navigation";
import type { SidebarMenu } from "@/features/permissions/types";

/**
 * 현재 로그인 사용자 정보
 * GET /api/auth/current-user 응답 데이터
 */
export interface CurrentUser {
    userId: number;
    loginId: string;
    employeeId: number;
    employeeName: string;

    // 사용자의 유효 권한 코드 목록
    roles: string[];

    // 접근 가능한 메뉴 코드 목록
    menus: string[];

    // 실행 가능한 상세 기능 권한 코드 목록
    permissions: string[];

    // 사이드바 구성용 메뉴 계층 정보
    sidebarMenus: SidebarMenu[];
}

/**
 * 공통 인증 Context 데이터 타입
 */
interface AuthContextType {
    user: CurrentUser | null;
    loading: boolean;
    hasRole: (roleCode: string) => boolean;
    hasMenu: (menuCode: string) => boolean;
    hasPermission: (permissionCode: string) => boolean;
    hasPermissions: (permissionCodes: string[]) => boolean;
    refreshUser: () => Promise<void>;
}

/**
 * 공통 인증 Context
 */
const AuthContext = createContext<AuthContextType | null>(null);

/**
 * 로그인 사용자 정보 및 접근 권한을
 * 하위 컴포넌트에 공유하는 Provider
 */
export function AuthProvider({
                                 children,
                             }: {
    children: ReactNode;
}) {
    const router = useRouter();

    // 현재 로그인 사용자 정보
    const [user, setUser] = useState<CurrentUser | null>(null);

    // 사용자 정보 조회 중 여부
    const [loading, setLoading] = useState(true);

    // 중복 인증 요청 방지
    const requestInProgress = useRef(false);

    // 로그인 화면 이동 중 여부
    const redirecting = useRef(false);

    /**
     * 현재 로그인 사용자 정보 조회
     *
     * 기존 GET /api/auth/current-user API 재사용
     * 인증 실패 시 로그인 화면으로 이동
     */
    const refreshUser = useCallback(async (): Promise<void> => {

        if (requestInProgress.current || redirecting.current) {
            return;
        }

        requestInProgress.current = true;

        try {
            const response = await fetch("/api/auth/current-user", {
                method: "GET",
                credentials: "same-origin",
                cache: "no-store",
            });

            /**
             * 로그인 인증 실패
             *
             * - 인증 쿠키 없음
             * - JWT 만료
             * - 사용자 계정 비활성화
             */
            if (response.status === 401) {
                redirecting.current = true;

                setUser(null);

                router.replace("/login");
                router.refresh();

                return;
            }

            /**
             * 기타 서버 오류 처리
             *
             * 일시적인 서버 오류로 강제 로그아웃하지 않음
             */
            if (!response.ok) {
                console.error(
                    "사용자 정보 조회 실패:",
                    response.status
                );

                return;
            }

            const result = await response.json();

            if (result.success) {
                setUser(result.data);
            } else {
                setUser(null);
            }

        } catch (error) {
            console.error("사용자 정보 조회 오류:", error);
        } finally {
            requestInProgress.current = false;
            setLoading(false);
        }
    }, [router]);

    /**
     * Provider 최초 실행 시 사용자 정보 조회
     *
     * - 최초 인증 상태 확인
     * - 60초마다 인증 상태 재확인
     * - 브라우저 창 활성화 시 인증 상태 재확인
     */
    useEffect(() => {
        void refreshUser();

        // 60초마다 인증 상태 확인
        const intervalId = window.setInterval(() => {
            void refreshUser();
        }, 60_000);

        // 브라우저 창 활성화 시 인증 상태 확인
        const handleFocus = () => {
            void refreshUser();
        };

        window.addEventListener("focus", handleFocus);

        /**
         * Provider 종료 시 이벤트 및 타이머 정리
         */
        return () => {
            window.clearInterval(intervalId);
            window.removeEventListener("focus", handleFocus);
        };
    }, [refreshUser]);

    /**
     * 로그인 사용자의 역할 보유 여부 확인
     *
     * @param roleCode - 확인할 역할 코드
     * @returns 역할 보유 여부
     */
    function hasRole(roleCode: string): boolean {
        return user?.roles.includes(roleCode) ?? false;
    }

    /**
     * 로그인 사용자의 메뉴 접근 권한 확인
     *
     * @param menuCode - 확인할 메뉴 코드
     * @returns 메뉴 접근 가능 여부
     */
    function hasMenu(menuCode: string): boolean {
        return user?.menus.includes(menuCode) ?? false;
    }

    /**
     * 로그인 사용자의 상세 기능 권한 확인
     *
     * @param permissionCode - 확인할 상세 기능 권한 코드
     * @returns 상세 기능 실행 가능 여부
     */
    function hasPermission(permissionCode: string): boolean {
        return user?.permissions.includes(permissionCode) ?? false;
    }

    /**
     * 로그인 사용자의 복수 상세 기능 권한 확인
     *
     * - 요청한 모든 권한을 보유해야 허용
     *
     * @param permissionCodes - 확인할 상세 기능 권한 코드 목록
     * @returns 모든 상세 기능 권한 보유 여부
     */
    function hasPermissions(permissionCodes: string[]): boolean {

        // 사용자 정보 또는 검사 대상이 없는 경우 접근 거부
        if (!user || permissionCodes.length === 0) {
            return false;
        }

        return permissionCodes.every(
            (permissionCode) =>
                user.permissions.includes(permissionCode)
        );
    }

    /**
     * 하위 컴포넌트에 인증 정보 및 권한 검사 함수 제공
     */
    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                hasRole,
                hasMenu,
                hasPermission,
                hasPermissions,
                refreshUser,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

/**
 * 공통 인증 정보 사용 Hook
 * AuthProvider 하위 컴포넌트에서만 사용 가능
 */
export function useAuth(): AuthContextType {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error(
            "useAuth는 AuthProvider 내부에서 사용해야 합니다."
        );
    }

    return context;
}