"use client";

import {
    useCallback,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";

import {
    usePathname,
    useRouter,
    useSearchParams,
} from "next/navigation";

import { useAuth } from "@/components/providers/AuthProvider";

import type {
    SidebarMenu,
} from "@/features/permissions/effective/types";

import type {
    WorkspaceOpenRequest,
    WorkspaceState,
    WorkspaceTab,
    WorkspaceTabParams,
    WorkspaceTabStatus,
} from "@/features/workspace/types";

import {
    canAddWorkspaceTab,
    canCloseWorkspaceTab,
    createWorkspaceMenuTabId,
    DEFAULT_WORKSPACE_TAB_STATUS,
    isWorkspaceHomePath,
    isWorkspaceProfilePath,
    normalizeWorkspacePath,
    requiresWorkspaceCloseConfirmation,
    WORKSPACE_HOME_MENU_CODE,
    WORKSPACE_HOME_PATH,
    WORKSPACE_HOME_TAB_ID,
    WORKSPACE_PROFILE_PATH,
    WORKSPACE_PROFILE_TAB_ID,
    WORKSPACE_PROFILE_TITLE,
    MAX_WORKSPACE_TABS,
} from "@/features/workspace/policy";

import {
    hasWorkspacePage,
} from "@/features/workspace/registry";

import {
    WorkspaceContext,
    type WorkspaceContextValue,
} from "@/features/workspace/context";

/**
 * 업무 탭 Provider Props
 */
interface WorkspaceProviderProps {
    children: ReactNode;
}

/**
 * 활성 업무 탭 종료 요청
 *
 * URL 이동이 완료된 후 기존 탭을 제거하기 위해
 * 종료 대상과 이동 경로를 관리합니다.
 */
interface PendingTabClose {
    tabId: string;
    sourceUrl: string;
    targetUrl: string;
    status: WorkspaceTabStatus;
}


/**
 * 업무 탭 접근 권한 확인 함수
 */
type ResolveWorkspaceTab = (
    request: WorkspaceOpenRequest,
) => WorkspaceTab | null;

/**
 * 업무 탭 초기 상태 생성
 */
function createInitialWorkspaceState(): WorkspaceState {

    return {
        tabs: [],
        activeTabId: null,
        tabStatuses: {},
    };
}


/**
 * 메뉴 경로 기준 메뉴 조회
 */
function findMenuByPath(
    menus: SidebarMenu[],
    pathname: string,
): SidebarMenu | null {

    const normalizedPath =
        normalizeWorkspacePath(pathname);

    const stack = [...menus];

    const visited = new Set<number>();

    while (stack.length > 0) {

        const menu = stack.pop();

        if (!menu || visited.has(menu.menuId)) {
            continue;
        }

        visited.add(menu.menuId);

        if (
            menu.menuPath &&
            normalizeWorkspacePath(menu.menuPath)
            === normalizedPath
        ) {
            return menu;
        }

        stack.push(...menu.children);
    }

    return null;
}


/**
 * 업무 탭 URL 생성
 *
 * 파라미터 순서가 달라도 동일한 URL로
 * 비교할 수 있도록 정렬합니다.
 */
function createWorkspaceUrl(
    pathname: string,
    params: WorkspaceTabParams,
): string {

    const searchParams =
        new URLSearchParams(Object.entries(params));

    searchParams.sort();

    const query = searchParams.toString();

    const normalizedPath =
        normalizeWorkspacePath(pathname);

    return query
        ? `${normalizedPath}?${query}`
        : normalizedPath;
}


/**
 * 업무 탭 파라미터 비교
 */
function areParamsEqual(
    first: WorkspaceTabParams,
    second: WorkspaceTabParams,
): boolean {

    const firstKeys = Object.keys(first);
    const secondKeys = Object.keys(second);

    if (firstKeys.length !== secondKeys.length) {
        return false;
    }

    return firstKeys.every(
        (key) =>
            Object.prototype.hasOwnProperty.call(
                second,
                key,
            ) &&
            first[key] === second[key],
    );
}


/**
 * 업무 탭 정보 비교
 */
function areWorkspaceTabsEqual(
    first: WorkspaceTab,
    second: WorkspaceTab,
): boolean {

    return (
        first.tabId === second.tabId &&
        first.type === second.type &&
        first.menuId === second.menuId &&
        first.menuCode === second.menuCode &&
        first.title === second.title &&
        first.pathname === second.pathname &&
        first.isPinned === second.isPinned &&
        areParamsEqual(
            first.params,
            second.params,
        )
    );
}


/**
 * 활성 업무 탭 변경
 */
function setActiveWorkspaceTab(
    state: WorkspaceState,
    tabId: string | null,
): WorkspaceState {

    if (state.activeTabId === tabId) {
        return state;
    }

    return {
        ...state,
        activeTabId: tabId,
    };
}


/**
 * 업무 탭 생성 및 활성화
 *
 * 동일한 업무 탭이 존재하면 기존 탭을 사용합니다.
 */
function upsertWorkspaceTab(
    state: WorkspaceState,
    tab: WorkspaceTab,
): WorkspaceState {

    const existingTab = state.tabs.find(
        (item) => item.tabId === tab.tabId,
    );

    if (existingTab) {

        const isSameTab =
            areWorkspaceTabsEqual(
                existingTab,
                tab,
            );

        if (
            isSameTab &&
            state.activeTabId === tab.tabId
        ) {
            return state;
        }

        return {
            ...state,

            tabs: isSameTab
                ? state.tabs
                : state.tabs.map(
                    (item) =>
                        item.tabId === tab.tabId
                            ? tab
                            : item,
                ),

            activeTabId: tab.tabId,
        };
    }

    if (!canAddWorkspaceTab(state.tabs.length)) {
        return state;
    }

    return {
        tabs: tab.isPinned
            ? [tab, ...state.tabs]
            : [...state.tabs, tab],

        activeTabId: tab.tabId,

        tabStatuses: {
            ...state.tabStatuses,

            [tab.tabId]: {
                ...DEFAULT_WORKSPACE_TAB_STATUS,
            },
        },
    };
}


/**
 * 업무 탭 제거
 *
 * 업무 탭 정보와 작업 상태를 함께 제거합니다.
 */
function removeWorkspaceTab(
    state: WorkspaceState,
    tabId: string,
): WorkspaceState {

    if (
        !state.tabs.some(
            (tab) => tab.tabId === tabId,
        )
    ) {
        return state;
    }

    const tabStatuses = {
        ...state.tabStatuses,
    };

    delete tabStatuses[tabId];

    return {
        tabs: state.tabs.filter(
            (tab) => tab.tabId !== tabId,
        ),

        activeTabId:
            state.activeTabId === tabId
                ? null
                : state.activeTabId,

        tabStatuses,
    };
}


/**
 * 업무 탭 접근 권한 및 홈 화면 동기화
 *
 * 접근 권한이 해제된 탭은 제거하고,
 * 접근 가능한 홈 화면을 고정 등록합니다.
 *
 * 실제 변경사항이 없다면 기존 상태를 반환합니다.
 */
function reconcileWorkspaceTabs(
    state: WorkspaceState,
    resolveTab: ResolveWorkspaceTab,
): WorkspaceState {

    const tabs: WorkspaceTab[] = [];

    const tabStatuses:
        Record<string, WorkspaceTabStatus> = {};

    for (const tab of state.tabs) {

        const resolvedTab = resolveTab({
            pathname: tab.pathname,
            params: tab.params,
        });

        if (
            !resolvedTab ||
            resolvedTab.tabId !== tab.tabId
        ) {
            continue;
        }

        tabs.push(
            areWorkspaceTabsEqual(tab, resolvedTab)
                ? tab
                : resolvedTab,
        );

        tabStatuses[tab.tabId] =
            state.tabStatuses[tab.tabId] ??
            {
                ...DEFAULT_WORKSPACE_TAB_STATUS,
            };
    }


    /**
     * 홈 화면 고정 등록
     *
     * 최대 개수에 도달한 경우 기존 탭을
     * 강제로 제거하지 않습니다.
     */
    const homeTab = resolveTab({
        pathname: WORKSPACE_HOME_PATH,
    });

    if (
        homeTab &&
        canAddWorkspaceTab(tabs.length) &&
        !tabs.some(
            (tab) => tab.tabId === homeTab.tabId,
        )
    ) {

        tabs.unshift(homeTab);

        tabStatuses[homeTab.tabId] = {
            ...DEFAULT_WORKSPACE_TAB_STATUS,
        };
    }


    const activeTabId = tabs.some(
        (tab) => tab.tabId === state.activeTabId,
    )
        ? state.activeTabId
        : null;


    const isSameTabs =
        tabs.length === state.tabs.length &&
        tabs.every(
            (tab, index) =>
                tab === state.tabs[index],
        );


    const isSameStatuses =
        Object.keys(tabStatuses).length ===
        Object.keys(state.tabStatuses).length &&
        tabs.every(
            (tab) =>
                tabStatuses[tab.tabId] ===
                state.tabStatuses[tab.tabId],
        );


    if (
        isSameTabs &&
        isSameStatuses &&
        activeTabId === state.activeTabId
    ) {
        return state;
    }

    return {
        tabs: isSameTabs
            ? state.tabs
            : tabs,

        activeTabId,

        tabStatuses: isSameStatuses
            ? state.tabStatuses
            : tabStatuses,
    };
}


/**
 * 현재 URL과 실제 업무 탭 상태를 일치시킵니다.
 *
 * 입력값 변경 여부만으로 동기화 완료를 판단하지 않습니다.
 * 이전 상태 갱신 이후에도 실제 활성 탭 또는 파라미터가 다르면
 * 동일 URL에서 다시 동기화할 수 있도록 합니다.
 *
 * 접근 권한 회수, 홈 고정, 최대 탭 개수 및 종료 보호 정책은
 * 기존 업무 탭 처리 함수를 그대로 사용합니다.
 */
function synchronizeWorkspaceState(
    state: WorkspaceState,
    resolveTab: ResolveWorkspaceTab,
    currentRouteTab: WorkspaceTab | null,
    currentUrl: string,
    pendingClose: PendingTabClose | null,
): WorkspaceState {

    let nextState = reconcileWorkspaceTabs(
        state,
        resolveTab,
    );

    // 활성 탭 종료 이동 중에는 대상 URL에 도착할 때까지 기존 탭을 유지합니다.
    if (pendingClose && currentUrl === pendingClose.sourceUrl) {
        return nextState;
    }

    // 대상 URL에 도착한 경우에만 기존 활성 탭의 최종 종료를 검사합니다.
    if (
        pendingClose &&
        currentUrl === pendingClose.targetUrl &&
        currentRouteTab
    ) {
        const closingTab = nextState.tabs.find(
            (tab) => tab.tabId === pendingClose.tabId,
        );

        const closingStatus =
            nextState.tabStatuses[pendingClose.tabId] ??
            DEFAULT_WORKSPACE_TAB_STATUS;

        // 이동 중 저장 또는 미저장 상태가 변경되면 기존 탭을 보호합니다.
        if (
            closingTab &&
            canCloseWorkspaceTab(closingTab, closingStatus) &&
            closingStatus.isDirty === pendingClose.status.isDirty
        ) {
            nextState = removeWorkspaceTab(
                nextState,
                pendingClose.tabId,
            );
        }
    }

    // 업무 탭으로 관리하지 않는 경로에서는 활성 상태만 초기화합니다.
    if (!currentRouteTab) {
        return setActiveWorkspaceTab(nextState, null);
    }

    // 최대 개수를 초과하면 기존 탭 상태를 그대로 유지합니다.
    // 기존 URL 복귀 Effect에서 접근 가능한 탭으로 이동합니다.
    const existingTab = nextState.tabs.find(
        (tab) => tab.tabId === currentRouteTab.tabId,
    );

    if (!existingTab && !canAddWorkspaceTab(nextState.tabs.length)) {
        return nextState;
    }

    // 신규 및 기존 탭 모두 현재 URL을 기준으로 활성화합니다.
    nextState = upsertWorkspaceTab(
        nextState,
        currentRouteTab,
    );

    return reconcileWorkspaceTabs(
        nextState,
        resolveTab,
    );
}


/**
 * 사용자별 업무 탭 Provider
 *
 * 로그인 사용자가 변경되면 외부 Provider의
 * key에 의해 새로운 인스턴스로 생성됩니다.
 */
function WorkspaceSessionProvider({
                                      children,
                                  }: WorkspaceProviderProps) {

    const router = useRouter();

    const pathname = usePathname();

    const searchParams = useSearchParams();

    const {
        user,
        loading,
        hasMenu,
    } = useAuth();


    /**
     * 업무 탭 상태
     */
    const [state, setState] =
        useState<WorkspaceState>(
            createInitialWorkspaceState,
        );


    /**
     * 활성 업무 탭 종료 요청
     */
    const [pendingClose, setPendingClose] =
        useState<PendingTabClose | null>(null);


    /**
     * 업무 화면 접근 권한 확인 및 탭 정보 생성
     */
    const resolveTab = useCallback(
        (
            request: WorkspaceOpenRequest,
        ): WorkspaceTab | null => {

            if (!user) {
                return null;
            }

            const normalizedPath =
                normalizeWorkspacePath(
                    request.pathname,
                );

            if (!hasWorkspacePage(normalizedPath)) {
                return null;
            }

            const params = {
                ...(request.params ?? {}),
            };


            // 인증 전용 내 정보 화면
            if (
                isWorkspaceProfilePath(normalizedPath)
            ) {
                return {
                    tabId: WORKSPACE_PROFILE_TAB_ID,
                    type: "PROFILE",
                    menuId: null,
                    menuCode: null,
                    title: WORKSPACE_PROFILE_TITLE,
                    pathname: WORKSPACE_PROFILE_PATH,
                    params,
                    isPinned: false,
                };
            }


            // 접근 가능한 메뉴 조회
            const menu = findMenuByPath(
                user.sidebarMenus,
                normalizedPath,
            );

            if (
                !menu ||
                !hasMenu(menu.menuCode)
            ) {
                return null;
            }


            // 홈 화면
            if (
                isWorkspaceHomePath(normalizedPath)
            ) {

                if (
                    menu.menuCode !==
                    WORKSPACE_HOME_MENU_CODE
                ) {
                    return null;
                }

                return {
                    tabId: WORKSPACE_HOME_TAB_ID,
                    type: "HOME",
                    menuId: menu.menuId,
                    menuCode: menu.menuCode,
                    title: menu.menuName,
                    pathname: WORKSPACE_HOME_PATH,
                    params,
                    isPinned: true,
                };
            }


            // 일반 업무 화면
            return {
                tabId: createWorkspaceMenuTabId(
                    menu.menuCode,
                ),
                type: "MENU",
                menuId: menu.menuId,
                menuCode: menu.menuCode,
                title: menu.menuName,
                pathname: normalizedPath,
                params,
                isPinned: false,
            };
        },
        [
            user,
            hasMenu,
        ],
    );


    /**
     * 현재 브라우저 URL
     */
    const currentQuery =
        searchParams.toString();

    const currentParams = useMemo(
        () =>
            Object.fromEntries(
                new URLSearchParams(currentQuery),
            ),
        [currentQuery],
    );

    const currentUrl = useMemo(
        () =>
            createWorkspaceUrl(
                pathname,
                currentParams,
            ),
        [
            pathname,
            currentParams,
        ],
    );


    /**
     * 현재 URL에 해당하는 업무 탭
     */
    const currentRouteTab = useMemo(
        () => {

            if (!user || !pathname) {
                return null;
            }

            return resolveTab({
                pathname,
                params: currentParams,
            });
        },
        [
            user,
            pathname,
            currentParams,
            resolveTab,
        ],
    );


    /**
     * 현재 접근 가능한 업무 탭
     *
     * 인증 정보를 확인하는 동안에는 기존 탭의
     * 컴포넌트 인스턴스를 유지합니다.
     */
    const accessibleTabs = useMemo(
        () => {

            if (!user) {
                return [];
            }

            if (loading) {
                return state.tabs;
            }

            return state.tabs.filter((tab) => {

                const resolvedTab = resolveTab({
                    pathname: tab.pathname,
                    params: tab.params,
                });

                return (
                    resolvedTab !== null &&
                    resolvedTab.tabId === tab.tabId
                );
            });
        },
        [
            user,
            loading,
            state.tabs,
            resolveTab,
        ],
    );


    /**
     * 접근 권한 및 URL과 업무 탭 상태 동기화
     *
     * 실제 상태가 일치할 때까지 동일한 입력값에서도 재검사합니다.
     * 동기화 결과가 동일 객체인 경우 상태를 변경하지 않으므로
     * 반복 렌더링이나 불필요한 탭 초기화를 방지합니다.
     *
     * 인증 확인 중에는 기존 업무 탭 인스턴스를 유지합니다.
     */
    if (!loading && user) {

        const nextState = synchronizeWorkspaceState(
            state,
            resolveTab,
            currentRouteTab,
            currentUrl,
            pendingClose,
        );

        if (nextState !== state) {
            setState(nextState);
        }

        // 종료 대상 URL 도착 또는 다른 경로로 이동한 경우 종료 요청을 정리합니다.
        if (pendingClose && currentUrl !== pendingClose.sourceUrl) {
            setPendingClose(null);
        }
    }


    /**
     * 활성 업무 탭 종료 요청 만료
     *
     * 네트워크 오류 등으로 URL 이동이 완료되지
     * 않는 경우 기존 탭을 유지합니다.
     */
    useEffect(() => {

        if (!pendingClose) {
            return;
        }

        const timeoutId = window.setTimeout(
            () => {

                setPendingClose((previous) =>
                    previous === pendingClose
                        ? null
                        : previous,
                );

            },
            15000,
        );

        return () => {
            window.clearTimeout(timeoutId);
        };

    }, [pendingClose]);


    /**
     * 직접 URL 접근 시 최대 개수 초과 처리
     */
    useEffect(() => {

        if (
            loading ||
            !user ||
            !currentRouteTab ||
            pendingClose
        ) {
            return;
        }

        const existingTab = accessibleTabs.find(
            (tab) =>
                tab.tabId === currentRouteTab.tabId,
        );

        if (
            existingTab ||
            canAddWorkspaceTab(accessibleTabs.length)
        ) {
            return;
        }

        const fallbackTab =
            accessibleTabs.find(
                (tab) =>
                    tab.tabId === state.activeTabId,
            ) ??
            accessibleTabs[0];

        if (!fallbackTab) {
            return;
        }

        router.replace(
            createWorkspaceUrl(
                fallbackTab.pathname,
                fallbackTab.params,
            ),
        );

    }, [
        loading,
        user,
        currentRouteTab,
        pendingClose,
        accessibleTabs,
        state.activeTabId,
        router,
    ]);


    /**
     * 업무 탭 활성화
     */
    const activateTab = useCallback(
        (tabId: string) => {

            if (
                loading ||
                !user ||
                pendingClose
            ) {
                return;
            }

            const tab = accessibleTabs.find(
                (item) => item.tabId === tabId,
            );

            if (!tab) {
                return;
            }

            const targetUrl = createWorkspaceUrl(
                tab.pathname,
                tab.params,
            );

            if (targetUrl === currentUrl) {

                setState((previous) =>
                    setActiveWorkspaceTab(
                        previous,
                        tabId,
                    ),
                );

                return;
            }

            router.push(targetUrl);
        },
        [
            loading,
            user,
            pendingClose,
            accessibleTabs,
            currentUrl,
            router,
        ],
    );


    /**
     * 업무 탭 열기
     */
    const openTab = useCallback(
        (request: WorkspaceOpenRequest) => {

            if (
                loading ||
                !user ||
                pendingClose
            ) {
                return;
            }

            const tab = resolveTab(request);

            if (!tab) {
                return;
            }

            const existingTab = accessibleTabs.find(
                (item) => item.tabId === tab.tabId,
            );


            /**
             * 파라미터가 없는 기존 메뉴 클릭은
             * 기존 업무 탭을 활성화합니다.
             */
            if (
                existingTab &&
                request.params === undefined
            ) {

                activateTab(existingTab.tabId);

                return;
            }


            // 신규 업무 탭 개수 제한
            if (
                !existingTab &&
                !canAddWorkspaceTab(
                    accessibleTabs.length,
                )
            ) {

                window.alert(
                    `업무 탭은 최대 ${MAX_WORKSPACE_TABS}개까지 열 수 있습니다.`,
                );

                return;
            }


            const targetUrl = createWorkspaceUrl(
                tab.pathname,
                tab.params,
            );


            if (targetUrl === currentUrl) {

                setState((previous) =>
                    upsertWorkspaceTab(
                        reconcileWorkspaceTabs(
                            previous,
                            resolveTab,
                        ),
                        tab,
                    ),
                );

                return;
            }

            router.push(targetUrl);
        },
        [
            loading,
            user,
            pendingClose,
            resolveTab,
            accessibleTabs,
            activateTab,
            currentUrl,
            router,
        ],
    );


    /**
     * 업무 탭 작업 상태 변경
     */
    const updateTabStatus = useCallback(
        (
            tabId: string,
            status: Partial<WorkspaceTabStatus>,
        ) => {

            setState((previous) => {

                if (
                    !previous.tabs.some(
                        (tab) => tab.tabId === tabId,
                    )
                ) {
                    return previous;
                }

                const currentStatus =
                    previous.tabStatuses[tabId] ??
                    DEFAULT_WORKSPACE_TAB_STATUS;

                const nextStatus = {
                    ...currentStatus,
                    ...status,
                };

                if (
                    currentStatus.isDirty ===
                    nextStatus.isDirty &&
                    currentStatus.isSaving ===
                    nextStatus.isSaving
                ) {
                    return previous;
                }

                return {
                    ...previous,

                    tabStatuses: {
                        ...previous.tabStatuses,
                        [tabId]: nextStatus,
                    },
                };
            });
        },
        [],
    );


    /**
     * 업무 탭 종료
     */
    const closeTab = useCallback(
        (tabId: string) => {

            if (
                loading ||
                !user ||
                pendingClose
            ) {
                return;
            }

            const tabIndex = accessibleTabs.findIndex(
                (tab) => tab.tabId === tabId,
            );

            if (tabIndex < 0) {
                return;
            }

            const tab = accessibleTabs[tabIndex];

            const status =
                state.tabStatuses[tabId] ??
                DEFAULT_WORKSPACE_TAB_STATUS;


            // 고정 탭 및 작업 중인 탭 종료 방지
            if (!canCloseWorkspaceTab(tab, status)) {

                if (status.isSaving) {

                    window.alert(
                        "작업이 진행 중입니다. 완료 후 다시 시도해 주세요.",
                    );
                }

                return;
            }


            const isActiveTab =
                currentRouteTab?.tabId === tabId ||
                state.activeTabId === tabId;


            const remainingTabs =
                accessibleTabs.filter(
                    (item) => item.tabId !== tabId,
                );


            /**
             * 활성 탭 종료 후 이동할 화면
             *
             * 왼쪽 탭을 우선하며 왼쪽 탭이 없으면
             * 오른쪽 탭 또는 홈 화면으로 이동합니다.
             */
            const nextTab = isActiveTab
                ? remainingTabs[tabIndex - 1] ??
                remainingTabs[tabIndex] ??
                resolveTab({
                    pathname: WORKSPACE_HOME_PATH,
                })
                : null;


            if (
                isActiveTab &&
                !nextTab
            ) {

                window.alert(
                    "마지막 업무 탭은 닫을 수 없습니다.",
                );

                return;
            }


            // 미저장 변경사항 종료 확인
            if (
                requiresWorkspaceCloseConfirmation(
                    status,
                ) &&
                !window.confirm(
                    "저장되지 않은 변경사항이 있습니다. 업무 탭을 닫으시겠습니까?",
                )
            ) {
                return;
            }


            /**
             * 비활성 업무 탭은 즉시 제거합니다.
             */
            if (!isActiveTab) {

                setState((previous) =>
                    reconcileWorkspaceTabs(
                        removeWorkspaceTab(
                            previous,
                            tabId,
                        ),
                        resolveTab,
                    ),
                );

                return;
            }


            /**
             * 활성 업무 탭은 URL 이동 완료 후
             * 제거하도록 종료 요청을 등록합니다.
             */
            if (nextTab) {

                const targetUrl = createWorkspaceUrl(
                    nextTab.pathname,
                    nextTab.params,
                );

                setPendingClose({
                    tabId,
                    sourceUrl: currentUrl,
                    targetUrl,
                    status: {
                        ...status,
                    },
                });

                router.replace(targetUrl);
            }
        },
        [
            loading,
            user,
            pendingClose,
            accessibleTabs,
            state.tabStatuses,
            state.activeTabId,
            currentRouteTab,
            currentUrl,
            resolveTab,
            router,
        ],
    );


    /**
     * 현재 URL과 일치하는 활성 업무 탭
     */
    const activeTabId = useMemo(
        () => {

            if (loading || !currentRouteTab) {
                return null;
            }

            const activeTab = accessibleTabs.find(
                (tab) =>
                    tab.tabId === state.activeTabId &&
                    tab.tabId === currentRouteTab.tabId,
            );

            if (
                !activeTab ||
                !areParamsEqual(
                    activeTab.params,
                    currentRouteTab.params,
                )
            ) {
                return null;
            }

            return activeTab.tabId;
        },
        [
            loading,
            currentRouteTab,
            accessibleTabs,
            state.activeTabId,
        ],
    );


    /**
     * 미저장 또는 작업 중인 업무 탭 확인
     */
    const hasPendingWork = accessibleTabs.some(
        (tab) => {

            const status =
                state.tabStatuses[tab.tabId];

            return (
                status?.isDirty === true ||
                status?.isSaving === true
            );
        },
    );


    /**
     * 브라우저 새로고침 및 종료 시 작업 보호
     */
    useEffect(() => {

        if (!hasPendingWork) {
            return;
        }

        const handleBeforeUnload = (
            event: BeforeUnloadEvent,
        ) => {

            event.preventDefault();

            event.returnValue = "";
        };

        window.addEventListener(
            "beforeunload",
            handleBeforeUnload,
        );

        return () => {

            window.removeEventListener(
                "beforeunload",
                handleBeforeUnload,
            );
        };

    }, [hasPendingWork]);


    /**
     * 업무 탭 Context 제공
     */
    const contextValue =
        useMemo<WorkspaceContextValue>(
            () => ({

                tabs: accessibleTabs,

                activeTabId,

                tabStatuses: state.tabStatuses,

                openTab,

                activateTab,

                closeTab,

                updateTabStatus,

                // 종료 대기 중인 업무 화면의 입력 및 전역 이벤트 차단
                closingTabId: pendingClose?.tabId ?? null,

                isWorkspaceRoute:
                    currentRouteTab !== null,

                isWorkspaceLoading:
                loading,

            }),
            [
                accessibleTabs,
                activeTabId,
                state.tabStatuses,
                openTab,
                activateTab,
                closeTab,
                updateTabStatus,
                pendingClose,
                currentRouteTab,
                loading,
            ],
        );


    return (

        <WorkspaceContext.Provider
            value={contextValue}
        >

            {children}

        </WorkspaceContext.Provider>

    );
}


/**
 * 공통 업무 탭 Provider
 *
 * 사용자 식별자를 React key로 사용하여
 * 로그인 사용자 변경 시 기존 업무 탭 상태와
 * 컴포넌트 인스턴스를 완전히 초기화합니다.
 */
export function WorkspaceProvider({
                                      children,
                                  }: WorkspaceProviderProps) {

    const { user } = useAuth();

    const sessionKey = user
        ? `USER:${user.userId}`
        : "UNAUTHENTICATED";

    return (

        <WorkspaceSessionProvider
            key={sessionKey}
        >

            {children}

        </WorkspaceSessionProvider>

    );
}
