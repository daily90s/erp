"use client";

import {
    useEffect,
    useState,
} from "react";

import {
    ChevronRight,
    Plus,
    Settings,
} from "lucide-react";

import { useRouter } from "next/navigation";

import {
    useAuth,
} from "@/components/providers/AuthProvider";

import {
    useWorkspace,
} from "@/features/workspace/context";

import {
    hasWorkspacePage,
} from "@/features/workspace/registry";

import {
    useWorkspaceTabActive,
} from "@/features/workspace/hooks/useWorkspaceTabActive";

import { getMenuIcon } from "@/lib/menus/icons";

import {
    getFavoriteMenusApi,
    saveFavoriteMenusApi,
} from "@/features/favorite-menus/api";

import {
    MAX_FAVORITE_MENUS,
    FAVORITE_MENU_MESSAGES,
} from "@/features/favorite-menus/policy";

import type {
    FavoriteMenuItem,
    FavoriteMenuResult,
} from "@/features/favorite-menus/types";

import FavoriteMenuSettingsModal
    from "./FavoriteMenuSettingsModal";

import "../favorite-menus.css";

type FavoriteAuthUser = NonNullable<
    ReturnType<typeof useAuth>["user"]
>;

interface FavoriteMenuPanelProps {
    user: FavoriteAuthUser;
}

interface FavoriteMenuLoadState {
    user: FavoriteAuthUser;
    data?: FavoriteMenuResult;
    error?: string;
}

/**
 * 홈 화면 빠른 메뉴
 *
 * 메뉴 접근 정책 및 업무 탭 이동 방식을 기존 Sidebar와 통일한다.
 */
export default function FavoriteMenuPanel({
    user,
}: FavoriteMenuPanelProps) {
    const router = useRouter();
    const { openTab } = useWorkspace();
    const { hasMenu } = useAuth();
    const isActive = useWorkspaceTabActive();

    const [result, setResult] = useState<FavoriteMenuLoadState | null>(null);
    const [settingsUser, setSettingsUser] = useState<FavoriteAuthUser | null>(null);
    const [refreshVersion, setRefreshVersion] = useState(0);

    // 이전 인증 정보에서 조회된 메뉴를 현재 화면에 노출하지 않는다.
    const currentResult = result?.user === user
        ? result
        : undefined;
    const data = currentResult?.data;

    useEffect(() => {
        if (!isActive) {
            return;
        }

        const controller = new AbortController();

        getFavoriteMenusApi(controller.signal)
            .then(data => {
                if (!controller.signal.aborted) {
                    setResult({ user, data });
                }
            })
            .catch(error => {
                if (!controller.signal.aborted) {
                    setResult({
                        user,
                        error: error instanceof Error
                            ? error.message
                            : FAVORITE_MENU_MESSAGES.LOAD_FAILED,
                    });
                }
            });

        return () => {
            controller.abort();
        };
    }, [user, isActive, refreshVersion]);

    /**
     * 탭 이동 시 현재 권한을 다시 확인한다.
     */
    function handleOpenMenu(menu: FavoriteMenuItem) {
        if (!hasMenu(menu.menuCode)) {
            setRefreshVersion(previous => previous + 1);
            return;
        }

        if (hasWorkspacePage(menu.menuPath)) {
            openTab({
                pathname: menu.menuPath,
            });
            return;
        }

        router.push(menu.menuPath);
    }

    async function handleSave(menuIds: number[]) {
        try {
            const saved = await saveFavoriteMenusApi({ menuIds });

            // 권한 갱신으로 사용자가 달라졌을 때 이전 조회 결과가
            // 새 조회 결과를 덮어쓰지 않도록 한다.
            setResult(previous =>
                previous?.user === user
                    ? { user, data: saved }
                    : previous,
            );
        } catch (error) {
            // 설정 도중 메뉴나 접근 권한이 변경된 경우 목록을 갱신한다.
            if (
                error instanceof Error &&
                error.message === FAVORITE_MENU_MESSAGES.MENU_CHANGED
            ) {
                try {
                    const latest = await getFavoriteMenusApi();

                    setResult(previous =>
                        previous?.user === user
                            ? { user, data: latest }
                            : previous,
                    );
                } catch {
                    // 원래 저장 오류 메시지를 유지한다.
                }
            }

            throw error;
        }
    }

    const favorites = (data?.favorites ?? [])
        .filter(menu => hasMenu(menu.menuCode))
        .slice(0, MAX_FAVORITE_MENUS);

    return (
        <section className="favorite-menu-panel">
            <header className="favorite-panel-header">
                <h2>빠른 메뉴</h2>

                <button
                    type="button"
                    className="favorite-settings-button"
                    disabled={!data}
                    onClick={() => setSettingsUser(user)}
                >
                    <Settings size={16} />
                    설정
                </button>
            </header>

            {currentResult?.error ? (
                <div className="favorite-load-error">
                    <p role="alert">{currentResult.error}</p>
                    <button
                        type="button"
                        className="favorite-button"
                        onClick={() => {
                            setResult(null);
                            setRefreshVersion(previous => previous + 1);
                        }}
                    >
                        다시 시도
                    </button>
                </div>
            ) : !data ? (
                <p className="favorite-empty-text" role="status">
                    빠른 메뉴를 불러오는 중입니다.
                </p>
            ) : (
                <div className="favorite-menu-grid">
                    {favorites.map(menu => {
                        const MenuIcon = getMenuIcon(menu.menuIcon);

                        return (
                            <button
                                key={menu.menuId}
                                type="button"
                                className="favorite-menu-tile"
                                onClick={() => handleOpenMenu(menu)}
                            >
                                <MenuIcon
                                    className="favorite-tile-icon"
                                    size={23}
                                />
                                <span className="favorite-tile-label">
                                    {menu.menuName}
                                </span>
                                <ChevronRight
                                    className="favorite-tile-arrow"
                                    size={15}
                                />
                            </button>
                        );
                    })}

                    {Array.from({
                        length: MAX_FAVORITE_MENUS - favorites.length,
                    }, (_, index) => (
                        <button
                            key={"empty-" + index}
                            type="button"
                            className="favorite-menu-tile favorite-menu-tile-empty"
                            onClick={() => setSettingsUser(user)}
                        >
                            <Plus size={23} />
                            <span>메뉴 추가</span>
                        </button>
                    ))}
                </div>
            )}

            {settingsUser === user && data && isActive && (
                <FavoriteMenuSettingsModal
                    availableMenus={data.availableMenus}
                    favorites={favorites}
                    onClose={() => setSettingsUser(null)}
                    onSave={handleSave}
                />
            )}
        </section>
    );
}
