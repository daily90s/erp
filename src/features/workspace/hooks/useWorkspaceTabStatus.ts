"use client";

import {
    useId,
    useLayoutEffect,
} from "react";

import {
    useOptionalWorkspaceTab,
} from "@/features/workspace/context";

import type {
    WorkspaceTabStatus,
} from "@/features/workspace/types";

/**
 * 개별 업무 컴포넌트 작업 상태 연동 Hook
 *
 * - 미저장 변경사항 전달
 * - 저장 진행 상태 전달
 * - 부모 및 하위 컴포넌트 상태 독립 관리
 * - 컴포넌트 종료 시 등록 상태 제거
 * - 업무 탭 외부 사용 시 기존 동작 유지
 */
export function useWorkspaceTabStatus({
                                          isDirty,
                                          isSaving,
                                      }: WorkspaceTabStatus): void {

    // 컴포넌트별 고유 상태 등록 식별자
    const sourceId = useId();

    // 업무 탭 외부에서는 null 반환
    const workspaceTab = useOptionalWorkspaceTab();

    const reportStatus =
        workspaceTab?.reportStatus;

    const removeStatus =
        workspaceTab?.removeStatus;

    /**
     * 현재 작업 상태 등록 및 갱신
     *
     * 화면 표시 전에 작업 상태를 동기화합니다.
     */
    useLayoutEffect(() => {

        reportStatus?.(
            sourceId,
            {
                isDirty,
                isSaving,
            },
        );

    }, [
        sourceId,
        reportStatus,
        isDirty,
        isSaving,
    ]);

    /**
     * 컴포넌트 종료 시 등록된 상태 제거
     *
     * 일반적인 상태 변경 시에는 제거하지 않습니다.
     */
    useLayoutEffect(() => {

        return () => {
            removeStatus?.(sourceId);
        };

    }, [
        sourceId,
        removeStatus,
    ]);
}