"use client";

import {
    useOptionalWorkspaceTab,
} from "@/features/workspace/context";

/**
 * 현재 업무 화면의 활성 상태 확인
 *
 * 업무 탭 외부의 공통 모달은 기존과 동일하게
 * 활성 상태로 처리합니다.
 */
export function useWorkspaceTabActive(): boolean {

    const workspaceTab =
        useOptionalWorkspaceTab();

    return workspaceTab?.isActive ?? true;
}