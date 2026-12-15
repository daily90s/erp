"use client";

import {
    createContext,
    useContext,
} from "react";

import type {
    WorkspaceOpenRequest,
    WorkspaceState,
    WorkspaceTabParams,
    WorkspaceTabStatus,
} from "./types";


/**
 * 전체 업무 탭 Context
 *
 * 공통 업무 탭 목록, 활성 상태 및
 * 업무 탭 제어 기능을 제공합니다.
 */
export interface WorkspaceContextValue
    extends WorkspaceState {

    // 업무 탭 열기
    openTab: (
        request: WorkspaceOpenRequest,
    ) => void;

    // 업무 탭 활성화
    activateTab: (
        tabId: string,
    ) => void;

    // 업무 탭 종료
    closeTab: (
        tabId: string,
    ) => void;

    // 업무 탭 작업 상태 변경
    updateTabStatus: (
        tabId: string,
        status: Partial<WorkspaceTabStatus>,
    ) => void;

    // 종료 처리 중인 업무 탭 식별자
    closingTabId: string | null;

    // 현재 URL의 업무 탭 접근 가능 여부
    isWorkspaceRoute: boolean;

    // 인증 정보 확인 중 여부
    isWorkspaceLoading: boolean;
}


/**
 * 개별 업무 탭 Context
 *
 * 각 업무 화면에서 자신의 탭 정보와
 * 작업 상태 변경 기능을 사용합니다.
 */
export interface WorkspaceTabContextValue {

    // 현재 업무 탭 식별자
    tabId: string;

    // 현재 업무 탭 활성화 여부
    isActive: boolean;

    // 현재 업무 탭 전달 파라미터
    params: WorkspaceTabParams;

    // 현재 업무 탭 작업 상태 변경
    updateStatus: (
        status: Partial<WorkspaceTabStatus>,
    ) => void;

    // 개별 컴포넌트 작업 상태 등록 및 갱신
    reportStatus: (
        sourceId: string,
        status: WorkspaceTabStatus,
    ) => void;

    // 개별 컴포넌트 작업 상태 등록 해제
    removeStatus: (
        sourceId: string,
    ) => void;
}


/**
 * 전체 업무 탭 Context 생성
 */
export const WorkspaceContext =
    createContext<WorkspaceContextValue | null>(
        null,
    );


/**
 * 개별 업무 탭 Context 생성
 */
export const WorkspaceTabContext =
    createContext<WorkspaceTabContextValue | null>(
        null,
    );


/**
 * 전체 업무 탭 Context 사용 Hook
 *
 * WorkspaceProvider 내부에서 사용합니다.
 */
export function useWorkspace():
    WorkspaceContextValue {

    const context = useContext(
        WorkspaceContext,
    );

    if (!context) {

        throw new Error(
            "useWorkspace must be used within WorkspaceProvider.",
        );
    }

    return context;
}


/**
 * 개별 업무 탭 Context 사용 Hook
 *
 * 업무 탭 내부에서만 사용합니다.
 */
export function useWorkspaceTab():
    WorkspaceTabContextValue {

    const context = useContext(
        WorkspaceTabContext,
    );

    if (!context) {

        throw new Error(
            "useWorkspaceTab must be used within WorkspaceTabContext.",
        );
    }

    return context;
}


/**
 * 선택적 업무 탭 Context 사용 Hook
 *
 * 업무 탭 내부와 외부에서 공통으로 사용되는
 * 컴포넌트에서 사용합니다.
 */
export function useOptionalWorkspaceTab():
    WorkspaceTabContextValue | null {

    return useContext(
        WorkspaceTabContext,
    );
}