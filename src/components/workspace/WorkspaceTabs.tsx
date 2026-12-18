"use client";

import {
    Home,
    X,
} from "lucide-react";

import Button from "@/components/common/Button";

import {
    useWorkspace,
} from "@/features/workspace/context";

import {
    DEFAULT_WORKSPACE_TAB_STATUS,
} from "@/features/workspace/policy";


/**
 * 공통 업무 탭 영역
 */
export default function WorkspaceTabs() {

    const {
        tabs,
        activeTabId,
        tabStatuses,
        activateTab,
        closeTab,
    } = useWorkspace();


    /**
     * 표시할 업무 탭이 없는 경우
     */
    if (tabs.length === 0) {
        return null;
    }


    return (
        <nav className="erp-workspace-tabs" aria-label="업무 탭">
            {tabs.map((tab) => {
                const isActive = activeTabId === tab.tabId;
                const status =
                    tabStatuses[tab.tabId] ?? DEFAULT_WORKSPACE_TAB_STATUS;

                return (
                    <div
                        key={tab.tabId}
                        className={`erp-workspace-tab${isActive ? " is-active" : ""}`}
                    >
                        {/* 탭 활성화와 기존 업무 화면 상태 유지 */}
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

                            {/* 미저장 변경사항 표시 */}
                            {status.isDirty && (
                                <span
                                    className="erp-workspace-tab-dirty"
                                    title="저장되지 않은 변경사항"
                                    role="img"
                                    aria-label="저장되지 않은 변경사항"
                                />
                            )}

                            {/* 작업 진행 상태 표시 */}
                            {status.isSaving && (
                                <span
                                    className="erp-workspace-tab-saving btn-spinner"
                                    title="작업 진행 중"
                                    role="img"
                                    aria-label="작업 진행 중"
                                />
                            )}
                        </button>

                        {/* 고정 탭은 종료할 수 없고 저장 중 종료도 제한한다. */}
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
        </nav>
    );
}
