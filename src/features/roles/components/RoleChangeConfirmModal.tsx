"use client";

import { useLayoutEffect } from "react";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";

/**
 * 권한 상속 변경사항 확인 모달 Props
 */
interface RoleChangeConfirmModalProps {
    open: boolean;
    saving: boolean;
    onCancel: () => void;
    onDiscard: () => void;
    onSave: () => Promise<void>;
}

/**
 * 권한 상속 변경사항 확인 모달
 *
 * - 권한 선택 변경 전 미저장 변경사항 확인
 * - 선택 변경 취소
 * - 변경사항 폐기 후 이동
 * - 변경사항 저장 후 이동
 */
export default function RoleChangeConfirmModal({
                                                   open,
                                                   saving,
                                                   onCancel,
                                                   onDiscard,
                                                   onSave,
                                               }: RoleChangeConfirmModalProps) {
    // 활성 업무 화면에서만 전역 이벤트 처리
    const isWorkspaceActive = useWorkspaceTabActive();


    /**
     * ESC 키를 통한 모달 닫기
     *
     * 저장 중에는 모달을 닫을 수 없습니다.
     */
    useLayoutEffect(() => {
        if (!open || !isWorkspaceActive) {
            return;
        }

        function handleKeyDown(
            event: KeyboardEvent
        ) {
            if (
                event.key === "Escape" &&
                !saving
            ) {
                event.preventDefault();
                onCancel();
            }
        }

        window.addEventListener(
            "keydown",
            handleKeyDown
        );

        return () => {
            window.removeEventListener(
                "keydown",
                handleKeyDown
            );
        };

    }, [open, saving, onCancel, isWorkspaceActive]);

    // 모달 미표시
    if (!open) {
        return null;
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">

            <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="role-change-confirm-title"
                aria-describedby="role-change-confirm-description"
                className="w-full max-w-md rounded-lg bg-white shadow-xl"
            >

                {/* 모달 헤더 */}
                <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">

                    <h2
                        id="role-change-confirm-title"
                        className="text-base font-semibold text-gray-900"
                    >
                        변경사항 확인
                    </h2>

                    {/* 닫기 버튼 */}
                    <button
                        type="button"
                        disabled={saving}
                        onClick={onCancel}
                        aria-label="변경사항 확인 닫기"
                        className="text-xl text-gray-500 hover:text-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        &times;
                    </button>

                </div>

                {/* 변경사항 안내 */}
                <div
                    id="role-change-confirm-description"
                    className="px-5 py-5"
                >

                    <div className="rounded-md border border-amber-200 bg-amber-50 p-4">

                        <p className="text-sm font-semibold text-amber-800">
                            저장하지 않은 변경사항이 있습니다.
                        </p>

                        <p className="mt-2 text-sm leading-relaxed text-gray-700">
                            다른 권한을 선택하기 전에 변경사항을
                            저장하시겠습니까?
                        </p>

                    </div>

                </div>

                {/* 모달 하단 버튼 */}
                <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4">

                    {/* 선택 변경 취소 */}
                    <button
                        type="button"
                        disabled={saving}
                        onClick={onCancel}
                        className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        취소
                    </button>

                    {/* 저장하지 않고 이동 */}
                    <button
                        type="button"
                        disabled={saving}
                        onClick={onDiscard}
                        className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        저장하지 않음
                    </button>

                    {/* 저장 후 이동 */}
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                            void onSave();
                        }}
                        className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {saving
                            ? "저장 중..."
                            : "저장"}
                    </button>

                </div>

            </section>

        </div>
    );
}
