"use client";

import {
    Home,
    X,
} from "lucide-react";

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

        <div
            className="
                flex min-w-0 shrink-0 items-end
                gap-1 overflow-x-auto
                border-b border-gray-200
                bg-gray-100 px-3 pt-2
            "
            aria-label="업무 탭"
        >

            {tabs.map((tab) => {

                const isActive =
                    activeTabId === tab.tabId;

                const status =
                    tabStatuses[tab.tabId] ??
                    DEFAULT_WORKSPACE_TAB_STATUS;


                return (

                    <div
                        key={tab.tabId}
                        className={`
                            flex h-10 shrink-0
                            items-center rounded-t-md
                            border border-b-0
                            transition-colors

                            ${isActive
                            ? `
                                    border-gray-200
                                    bg-white
                                    text-blue-700
                                `
                            : `
                                    border-transparent
                                    bg-gray-100
                                    text-gray-600
                                    hover:bg-gray-200
                                `
                        }
                        `}
                    >

                        {/* 업무 탭 활성화 버튼 */}
                        <button
                            type="button"
                            onClick={() =>
                                activateTab(tab.tabId)
                            }
                            aria-current={
                                isActive
                                    ? "page"
                                    : undefined
                            }
                            title={tab.title}
                            className={`
                                flex h-full min-w-0
                                items-center gap-2
                                whitespace-nowrap
                                text-sm
                                ${tab.isPinned
                                ? "px-4"
                                : "pl-4 pr-2"
                            }
                                ${isActive
                                ? "font-semibold"
                                : "font-medium"
                            }
                            `}
                        >

                            {/* 홈 화면 아이콘 */}
                            {tab.type === "HOME" && (

                                <Home
                                    size={15}
                                    aria-hidden="true"
                                />

                            )}


                            {/* 업무 탭 명칭 */}
                            <span>
                                {tab.title}
                            </span>


                            {/* 미저장 변경사항 표시 */}
                            {status.isDirty && (

                                <span
                                    className="
                                        h-2 w-2 shrink-0
                                        rounded-full
                                        bg-amber-500
                                    "
                                    title="저장되지 않은 변경사항"
                                    aria-label="저장되지 않은 변경사항"
                                />

                            )}


                            {/* 작업 진행 상태 표시 */}
                            {status.isSaving && (

                                <span
                                    className="
                                        h-3 w-3 shrink-0
                                        animate-spin
                                        rounded-full
                                        border-2
                                        border-gray-300
                                        border-t-blue-600
                                    "
                                    title="작업 진행 중"
                                    aria-label="작업 진행 중"
                                />

                            )}

                        </button>


                        {/* 업무 탭 종료 버튼 */}
                        {!tab.isPinned && (

                            <button
                                type="button"
                                disabled={status.isSaving}
                                onClick={() =>
                                    closeTab(tab.tabId)
                                }
                                title={
                                    status.isSaving
                                        ? "작업 진행 중"
                                        : `${tab.title} 닫기`
                                }
                                aria-label={`${tab.title} 닫기`}
                                className="
                                    mr-2 flex h-6 w-6
                                    shrink-0 items-center
                                    justify-center
                                    rounded
                                    text-gray-400
                                    transition-colors
                                    hover:bg-gray-200
                                    hover:text-gray-700
                                    disabled:cursor-not-allowed
                                    disabled:opacity-40
                                "
                            >

                                <X
                                    size={14}
                                    aria-hidden="true"
                                />

                            </button>

                        )}

                    </div>

                );

            })}

        </div>

    );

}