"use client";

import {
    useEffect,
    useId,
    useRef,
    useState,
} from "react";

import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Home,
    X,
} from "lucide-react";

import Button from "@/components/common/Button";
import { useWorkspace } from "@/features/workspace/context";
import { DEFAULT_WORKSPACE_TAB_STATUS } from "@/features/workspace/policy";


/** 업무 탭 가로 스크롤 및 이동 버튼 상태 */
interface WorkspaceScrollState {
    hasOverflow: boolean;
    canScrollLeft: boolean;
    canScrollRight: boolean;
}

const INITIAL_SCROLL_STATE: WorkspaceScrollState = {
    hasOverflow: false,
    canScrollLeft: false,
    canScrollRight: false,
};


/**
 * 전체 탭 너비와 표시 영역을 비교해 이동 버튼의 상태를 계산한다.
 * 실제 스크롤 위치는 소수점 오차를 고려하여 판단한다.
 */
function getScrollState(
    nav: HTMLElement,
    viewport: HTMLElement,
    track: HTMLElement,
): WorkspaceScrollState {

    return {
        hasOverflow: track.scrollWidth > nav.clientWidth,
        canScrollLeft: viewport.scrollLeft > 1,
        canScrollRight:
            viewport.scrollLeft + viewport.clientWidth <
            viewport.scrollWidth - 1,
    };
}


/**
 * 탭이 가려진 경우에만 가로 스크롤을 이동한다.
 *
 * scrollIntoView 대신 업무 탭 자체의 가로 위치를 조정하여
 * 업무 본문의 세로 스크롤 위치는 변경하지 않는다.
 */
function revealTab(
    viewport: HTMLElement,
    tab: HTMLElement,
): void {

    const viewportBounds = viewport.getBoundingClientRect();
    const tabBounds = tab.getBoundingClientRect();

    if (tabBounds.left < viewportBounds.left) {
        viewport.scrollLeft += tabBounds.left - viewportBounds.left;
    } else if (tabBounds.right > viewportBounds.right) {
        viewport.scrollLeft += tabBounds.right - viewportBounds.right;
    }
}


/**
 * 공통 업무 탭 영역
 *
 * 기존 탭 활성화, 종료 및 작업 상태 정책은 WorkspaceProvider에 위임한다.
 * 이 컴포넌트에서는 가로 스크롤과 전체 탭 목록의 표시만 관리한다.
 */
export default function WorkspaceTabs() {

    const {
        tabs,
        activeTabId,
        tabStatuses,
        activateTab,
        closeTab,
    } = useWorkspace();

    const navRef = useRef<HTMLElement>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const listRegionRef = useRef<HTMLDivElement>(null);
    const listButtonRef = useRef<HTMLButtonElement>(null);

    const [scrollState, setScrollState] =
        useState<WorkspaceScrollState>(INITIAL_SCROLL_STATE);
    const [isListOpen, setIsListOpen] = useState(false);

    const listId = useId();
    const tabCount = tabs.length;
    const hasTabs = tabCount > 0;

    const {
        hasOverflow,
        canScrollLeft,
        canScrollRight,
    } = scrollState;


    /**
     * 화면 크기, 탭 너비 및 스크롤 위치가 달라질 때 이동 버튼을 갱신한다.
     *
     * 전체 탭 너비를 바깥 영역과 비교하여 이동 버튼 자체의 너비 때문에
     * 오버플로우 상태가 반복적으로 변경되는 문제를 방지한다.
     */
    useEffect(() => {

        const nav = navRef.current;
        const viewport = viewportRef.current;
        const track = trackRef.current;

        if (!hasTabs || !nav || !viewport || !track) {
            return;
        }

        let frameId = 0;

        const measure = () => {

            frameId = 0;

            const nextState = getScrollState(nav, viewport, track);

            setScrollState((previous) => {
                if (
                    previous.hasOverflow === nextState.hasOverflow &&
                    previous.canScrollLeft === nextState.canScrollLeft &&
                    previous.canScrollRight === nextState.canScrollRight
                ) {
                    return previous;
                }

                return nextState;
            });

            if (!nextState.hasOverflow) {
                setIsListOpen(false);
            }
        };

        // 여러 크기 변경 및 스크롤 이벤트는 프레임당 한 번만 처리한다.
        const scheduleMeasure = () => {
            if (!frameId) {
                frameId = window.requestAnimationFrame(measure);
            }
        };

        const observer = new ResizeObserver(scheduleMeasure);

        observer.observe(nav);
        observer.observe(viewport);
        observer.observe(track);

        viewport.addEventListener("scroll", scheduleMeasure, {
            passive: true,
        });

        scheduleMeasure();

        return () => {
            observer.disconnect();
            viewport.removeEventListener("scroll", scheduleMeasure);
            window.cancelAnimationFrame(frameId);
        };

    }, [hasTabs]);


    /**
     * 신규 탭, 기존 탭 전환 또는 이동 버튼 표시 변경 시 활성 탭을 노출한다.
     * ref가 연결되고 실제 레이아웃이 반영된 뒤 가로 위치를 계산한다.
     */
    useEffect(() => {

        const frameId = window.requestAnimationFrame(() => {

            const viewport = viewportRef.current;
            const activeTab = trackRef.current?.querySelector<HTMLElement>(
                ".erp-workspace-tab.is-active",
            );

            if (viewport && activeTab) {
                revealTab(viewport, activeTab);
            }
        });

        return () => window.cancelAnimationFrame(frameId);

    }, [activeTabId, tabCount, hasOverflow]);


    /**
     * 전체 업무 탭 목록 외부 클릭 및 Escape 입력 시 목록을 닫는다.
     * 목록이 열린 동안에만 문서 이벤트를 구독한다.
     */
    useEffect(() => {

        if (!isListOpen) {
            return;
        }

        const handlePointerDown = (event: PointerEvent) => {
            if (
                event.target instanceof Node &&
                !listRegionRef.current?.contains(event.target)
            ) {
                setIsListOpen(false);
            }
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                setIsListOpen(false);
                listButtonRef.current?.focus();
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };

    }, [isListOpen]);


    /** 좌우 이동 버튼으로 현재 표시 영역만큼 이동한다. */
    function moveTabs(direction: -1 | 1): void {

        const viewport = viewportRef.current;

        if (!viewport) {
            return;
        }

        const reduceMotion = window.matchMedia(
            "(prefers-reduced-motion: reduce)",
        ).matches;

        viewport.scrollBy({
            left: direction * Math.max(80, viewport.clientWidth * 0.75),
            behavior: reduceMotion ? "auto" : "smooth",
        });
    }


    /**
     * 전체 탭 목록 선택 시 기존 업무 탭을 활성화한다.
     * 이미 활성화된 탭을 선택한 경우에도 해당 탭이 보이도록 이동한다.
     */
    function selectFromList(tabId: string): void {

        const viewport = viewportRef.current;
        const tab = Array.from(trackRef.current?.children ?? []).find(
            (element): element is HTMLElement =>
                element instanceof HTMLElement &&
                element.dataset.tabId === tabId,
        );

        setIsListOpen(false);
        activateTab(tabId);

        if (viewport && tab) {
            tab.querySelector<HTMLButtonElement>(
                ".erp-workspace-tab-label",
            )?.focus({ preventScroll: true });

            revealTab(viewport, tab);
        }
    }


    if (!hasTabs) {
        return null;
    }


    return (
        <nav
            ref={navRef}
            className="erp-workspace-tabs"
            aria-label="업무 탭"
        >
            {hasOverflow && (
                <div className="erp-workspace-tab-controls">
                    <Button
                        variant="icon"
                        className="erp-workspace-scroll-button"
                        disabled={!canScrollLeft}
                        onClick={() => moveTabs(-1)}
                        title="이전 업무 탭 보기"
                        aria-label="이전 업무 탭 보기"
                    >
                        <ChevronLeft size={18} aria-hidden="true" />
                    </Button>
                </div>
            )}

            <div ref={viewportRef} className="erp-workspace-tab-viewport">
                <div ref={trackRef} className="erp-workspace-tab-track">
                    {tabs.map((tab) => {

                        const isActive = activeTabId === tab.tabId;
                        const status =
                            tabStatuses[tab.tabId] ?? DEFAULT_WORKSPACE_TAB_STATUS;

                        return (
                            <div
                                key={tab.tabId}
                                data-tab-id={tab.tabId}
                                className={`erp-workspace-tab${isActive ? " is-active" : ""}`}
                            >
                                {/* 기존 업무 화면 활성화 및 상태 유지 */}
                                <button
                                    type="button"
                                    onClick={() => activateTab(tab.tabId)}
                                    aria-current={isActive ? "page" : undefined}
                                    title={tab.title}
                                    className={`erp-workspace-tab-label${tab.isPinned ? " is-pinned" : ""}`}
                                >
                                    {tab.type === "HOME" && (
                                        <Home size={17} aria-hidden="true" />
                                    )}

                                    <span className="erp-workspace-tab-title">
                                        {tab.title}
                                    </span>

                                    {status.isDirty && (
                                        <span
                                            className="erp-workspace-tab-dirty"
                                            title="저장되지 않은 변경사항"
                                            role="img"
                                            aria-label="저장되지 않은 변경사항"
                                        />
                                    )}

                                    {status.isSaving && (
                                        <span
                                            className="erp-workspace-tab-saving btn-spinner"
                                            title="작업 진행 중"
                                            role="img"
                                            aria-label="작업 진행 중"
                                        />
                                    )}
                                </button>

                                {/* 고정 탭 및 저장 중인 탭은 종료하지 않는다. */}
                                {!tab.isPinned && (
                                    <Button
                                        variant="icon"
                                        className="erp-workspace-tab-close"
                                        disabled={status.isSaving}
                                        onClick={() => closeTab(tab.tabId)}
                                        title={status.isSaving
                                            ? "작업 진행 중"
                                            : `${tab.title} 닫기`}
                                        aria-label={`${tab.title} 닫기`}
                                    >
                                        <X size={15} aria-hidden="true" />
                                    </Button>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            {hasOverflow && (
                <div className="erp-workspace-tab-controls is-end">
                    <Button
                        variant="icon"
                        className="erp-workspace-scroll-button"
                        disabled={!canScrollRight}
                        onClick={() => moveTabs(1)}
                        title="다음 업무 탭 보기"
                        aria-label="다음 업무 탭 보기"
                    >
                        <ChevronRight size={18} aria-hidden="true" />
                    </Button>

                    {/* 전체 업무 탭 목록은 스크롤 영역 외부에 배치한다. */}
                    <div ref={listRegionRef} className="erp-workspace-tab-list">
                        <Button
                            ref={listButtonRef}
                            variant="icon"
                            className="erp-workspace-scroll-button"
                            onClick={() => setIsListOpen((previous) => !previous)}
                            title={`전체 업무 탭 (${tabCount}개)`}
                            aria-label={`전체 업무 탭 (${tabCount}개)`}
                            aria-expanded={isListOpen}
                            aria-controls={isListOpen ? listId : undefined}
                        >
                            <ChevronDown size={18} aria-hidden="true" />
                        </Button>

                        {isListOpen && (
                            <div
                                id={listId}
                                className="erp-workspace-tab-list-panel"
                                role="group"
                                aria-label="열려 있는 업무 탭"
                            >
                                {tabs.map((tab) => {

                                    const isActive = activeTabId === tab.tabId;
                                    const status =
                                        tabStatuses[tab.tabId] ?? DEFAULT_WORKSPACE_TAB_STATUS;

                                    return (
                                        <button
                                            key={tab.tabId}
                                            type="button"
                                            className={`erp-workspace-tab-list-item${isActive ? " is-active" : ""}`}
                                            aria-current={isActive ? "page" : undefined}
                                            title={tab.title}
                                            onClick={() => selectFromList(tab.tabId)}
                                        >
                                            {tab.type === "HOME" && (
                                                <Home size={16} aria-hidden="true" />
                                            )}

                                            <span className="erp-workspace-tab-title">
                                                {tab.title}
                                            </span>

                                            {status.isDirty && (
                                                <span
                                                    className="erp-workspace-tab-dirty"
                                                    title="저장되지 않은 변경사항"
                                                    role="img"
                                                    aria-label="저장되지 않은 변경사항"
                                                />
                                            )}

                                            {status.isSaving && (
                                                <span
                                                    className="erp-workspace-tab-saving btn-spinner"
                                                    title="작업 진행 중"
                                                    role="img"
                                                    aria-label="작업 진행 중"
                                                />
                                            )}

                                            {isActive && (
                                                <Check size={16} aria-hidden="true" />
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </nav>
    );
}
