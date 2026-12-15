"use client";

import { useLayoutEffect } from "react";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";
import { AlertTriangle, X } from "lucide-react";

/**
 * 미저장 권한 변경사항 확인 팝업 Props
 */
interface UserRoleChangeConfirmModalProps {
    open: boolean;
    saving: boolean;

    onCancel: () => void;
    onDiscard: () => void;
    onSave: () => Promise<void>;
}

/**
 * 미저장 권한 변경사항 확인 팝업
 *
 * - 취소: 현재 사용자 및 변경사항 유지
 * - 저장하지 않음: 변경사항 폐기 후 이동
 * - 저장: 변경사항 저장 성공 후 이동
 *
 * 실제 권한 저장 및 사용자 변경은
 * 상위 페이지에서 처리합니다.
 */
export default function UserRoleChangeConfirmModal({
                                                       open,
                                                       saving,
                                                       onCancel,
                                                       onDiscard,
                                                       onSave,
                                                   }: UserRoleChangeConfirmModalProps) {
    // 활성 업무 화면에서만 전역 이벤트 처리
    const isWorkspaceActive = useWorkspaceTabActive();


    /**
     * ESC 키를 통한 팝업 닫기
     *
     * 저장 중에는 팝업을 닫을 수 없습니다.
     */
    useLayoutEffect(() => {

        if (!open || saving || !isWorkspaceActive) {
            return;
        }

        function handleKeyDown(event: KeyboardEvent) {

            if (event.key === "Escape") {
                onCancel();
            }

        }

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener(
                "keydown",
                handleKeyDown
            );
        };

    }, [open, saving, onCancel, isWorkspaceActive]);

    if (!open) {
        return null;
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">

            {/* 확인 팝업 */}
            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="role-change-modal-title"
                aria-describedby="role-change-modal-description"
                className="w-full max-w-[480px] rounded-lg bg-white shadow-xl"
            >

                {/* 팝업 제목 */}
                <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">

                    <h2
                        id="role-change-modal-title"
                        className="text-lg font-semibold text-slate-900"
                    >
                        변경사항 확인
                    </h2>

                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={saving}
                        aria-label="팝업 닫기"
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <X size={20} />
                    </button>

                </div>

                {/* 안내 문구 */}
                <div className="flex items-start gap-4 px-6 py-6">

                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-50">

                        <AlertTriangle
                            size={24}
                            className="text-amber-600"
                        />

                    </div>

                    <div
                        id="role-change-modal-description"
                        className="min-w-0"
                    >

                        <p className="font-semibold text-slate-900">
                            저장하지 않은 변경사항이 있습니다.
                        </p>

                        <p className="mt-2 text-sm leading-6 text-slate-600">
                            다른 사용자를 선택하기 전에
                            변경사항을 저장하시겠습니까?
                        </p>

                    </div>

                </div>

                {/* 하단 버튼 영역 */}
                <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">

                    {/* 취소 */}
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={saving}
                        className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        취소
                    </button>

                    {/* 저장하지 않음 */}
                    <button
                        type="button"
                        onClick={onDiscard}
                        disabled={saving}
                        className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        저장하지 않음
                    </button>

                    {/* 저장 */}
                    <button
                        type="button"
                        onClick={() => void onSave()}
                        disabled={saving}
                        className="rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        {saving ? "저장 중..." : "저장"}
                    </button>

                </div>

            </section>

        </div>
    );
}
