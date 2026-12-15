"use client";

import {
    memo,
    useCallback,
    useMemo,
    useRef,
    type ReactNode,
} from "react";

import {
    useWorkspace,
    WorkspaceTabContext,
    type WorkspaceTabContextValue,
} from "@/features/workspace/context";

import {
    getWorkspacePage,
} from "@/features/workspace/registry";

import type {
    WorkspaceTab,
    WorkspaceTabStatus,
} from "@/features/workspace/types";


/**
 * 개별 업무 화면 Props
 */
interface WorkspacePageProps {

    tab: WorkspaceTab;

    isActive: boolean;

    isClosing: boolean;

    updateTabStatus: (
        tabId: string,
        status: Partial<WorkspaceTabStatus>,
    ) => void;
}


/**
 * 개별 업무 화면 렌더링
 *
 * 비활성화된 업무 화면도 컴포넌트 인스턴스를
 * 유지하여 기존 입력값 및 조회 상태를 보존합니다.
 *
 * 탭 종료 또는 접근 권한 해제 시에는
 * 해당 컴포넌트를 제거합니다.
 */
const WorkspacePage = memo(
    function WorkspacePage({
                               tab,
                               isActive,
                               isClosing,
                               updateTabStatus,
                           }: WorkspacePageProps) {

        /**
         * 업무 화면 컴포넌트 조회
         */
        const Page = getWorkspacePage(
            tab.pathname,
        );


        /**
         * 개별 업무 컴포넌트의 작업 상태
         *
         * 부모 페이지와 하위 등록·수정 폼의
         * 작업 상태를 독립적으로 관리합니다.
         */
        const statusSourcesRef = useRef(
            new Map<string, WorkspaceTabStatus>(),
        );


        /**
         * 개별 업무 탭 작업 상태 변경
         */
        const updateStatus = useCallback(
            (
                status: Partial<WorkspaceTabStatus>,
            ) => {

                updateTabStatus(
                    tab.tabId,
                    status,
                );
            },
            [
                tab.tabId,
                updateTabStatus,
            ],
        );


        /**
         * 개별 컴포넌트 작업 상태 합산
         *
         * 하나 이상의 컴포넌트에 미저장 변경사항
         * 또는 저장 진행 상태가 존재하면
         * 해당 업무 탭에 반영합니다.
         */
        const publishStatus = useCallback(() => {

            let isDirty = false;
            let isSaving = false;

            for (
                const status of
                statusSourcesRef.current.values()
                ) {

                isDirty =
                    isDirty || status.isDirty;

                isSaving =
                    isSaving || status.isSaving;

                // 두 상태가 모두 확인되면 추가 검사 불필요
                if (isDirty && isSaving) {
                    break;
                }
            }

            updateStatus({
                isDirty,
                isSaving,
            });

        }, [updateStatus]);


        /**
         * 개별 컴포넌트 작업 상태 등록 및 갱신
         */
        const reportStatus = useCallback((
            sourceId: string,
            status: WorkspaceTabStatus,
        ) => {

            const previous =
                statusSourcesRef.current.get(
                    sourceId,
                );

            // 동일한 상태의 중복 갱신 방지
            if (
                previous &&
                previous.isDirty === status.isDirty &&
                previous.isSaving === status.isSaving
            ) {
                return;
            }

            statusSourcesRef.current.set(
                sourceId,
                {
                    isDirty: status.isDirty,
                    isSaving: status.isSaving,
                },
            );

            publishStatus();

        }, [publishStatus]);


        /**
         * 개별 컴포넌트 작업 상태 등록 해제
         *
         * 하위 폼이 종료되어도 다른 컴포넌트의
         * 작업 상태는 유지합니다.
         */
        const removeStatus = useCallback((
            sourceId: string,
        ) => {

            const removed =
                statusSourcesRef.current.delete(
                    sourceId,
                );

            if (removed) {
                publishStatus();
            }

        }, [publishStatus]);


        /**
         * 개별 업무 탭 Context
         */
        const contextValue =
            useMemo<WorkspaceTabContextValue>(
                () => ({

                    tabId: tab.tabId,

                    isActive:
                        isActive && !isClosing,

                    params: tab.params,

                    updateStatus,

                    reportStatus,

                    removeStatus,

                }),
                [
                    tab.tabId,
                    tab.params,
                    isActive,
                    isClosing,
                    updateStatus,
                    reportStatus,
                    removeStatus,
                ],
            );


        /**
         * 등록되지 않은 업무 화면
         */
        if (!Page) {
            return null;
        }


        return (

            <WorkspaceTabContext.Provider
                value={contextValue}
            >

                <div
                    hidden={!isActive}
                    inert={!isActive || isClosing}
                    aria-hidden={!isActive}
                    className="min-w-0"
                    style={
                        isActive
                            ? undefined
                            : {
                                display: "none",
                            }
                    }
                >

                    <Page />

                </div>

            </WorkspaceTabContext.Provider>

        );

    },
);


/**
 * 업무 화면 영역 Props
 */
interface WorkspaceContentProps {

    // 기존 라우팅 화면 및 접근 제한 화면
    children?: ReactNode;
}


/**
 * 공통 업무 화면 영역
 *
 * 열려 있는 업무 탭은 계속 유지하고
 * 현재 활성화된 업무 화면만 표시합니다.
 *
 * 인증 확인 및 URL 동기화 과정에서
 * 기존 화면이 중복 생성되지 않도록 처리합니다.
 */
export default function WorkspaceContent({
                                             children,
                                         }: WorkspaceContentProps) {

    const {
        tabs,
        activeTabId,
        updateTabStatus,
        closingTabId,
        isWorkspaceRoute,
        isWorkspaceLoading,
    } = useWorkspace();


    /**
     * 활성 업무 탭 존재 여부
     */
    const hasActiveTab = tabs.some(
        (tab) =>
            tab.tabId === activeTabId,
    );


    /**
     * 업무 화면 준비 중 여부
     *
     * 인증 정보를 확인 중이거나
     * 접근 가능한 업무 화면의 탭이 아직
     * 활성화되지 않은 경우입니다.
     */
    const isPreparingWorkspace =
        isWorkspaceLoading ||
        (
            isWorkspaceRoute &&
            !hasActiveTab
        );


    /**
     * 기존 라우팅 화면 표시 여부
     *
     * 인증 확인 및 업무 탭 동기화가 완료되고
     * 현재 URL이 접근 가능한 업무 탭에
     * 해당하지 않는 경우에만 표시합니다.
     */
    const shouldRenderFallback =
        !isWorkspaceLoading &&
        !isWorkspaceRoute;


    return (

        <div className="min-w-0">

            {/* 기존 업무 탭 컴포넌트 유지 */}
            {tabs.map((tab) => (

                <WorkspacePage
                    key={tab.tabId}
                    tab={tab}
                    isActive={
                        !isWorkspaceLoading &&
                        tab.tabId === activeTabId
                    }
                    isClosing={
                        closingTabId === tab.tabId
                    }
                    updateTabStatus={
                        updateTabStatus
                    }
                />

            ))}


            {/* 업무 화면 준비 상태 */}
            {isPreparingWorkspace && (

                <div
                    role="status"
                    className="
                        flex min-h-40
                        items-center justify-center
                        gap-3 text-sm text-gray-500
                    "
                >

                    <span
                        aria-hidden="true"
                        className="
                            h-5 w-5 animate-spin
                            rounded-full border-2
                            border-gray-200
                            border-t-blue-600
                        "
                    />

                    <span>
                        업무 화면을 준비하고 있습니다.
                    </span>

                </div>

            )}


            {/* 기존 라우팅 및 접근 제한 화면 */}
            {shouldRenderFallback && children}

        </div>

    );

}