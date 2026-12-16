"use client";

import {
    useEffect,
    useId,
    useRef,
    useState,
    type FormEvent,
    type KeyboardEvent
} from "react";

import { X } from "lucide-react";

import ScheduleForm from "./ScheduleForm";

import type {
    ScheduleInput,
    ScheduleModalMode
} from "@/features/schedules/types";

import {
    buildScheduleInput,
    createScheduleFormValues,
    getScheduleFormValues,
    getScheduleDetailScope,
    type ScheduleFormValues,
    type ScheduleModalState,
    type ScheduleScopeOption
} from "@/features/schedules/schedule-form";

import {
    useWorkspaceTabStatus
} from "@/features/workspace/hooks/useWorkspaceTabStatus";

import {
    useWorkspaceTabActive
} from "@/features/workspace/hooks/useWorkspaceTabActive";

import "../schedule-modal.css";

interface ScheduleModalProps {
    state: ScheduleModalState;
    createScopes: readonly ScheduleScopeOption[];

    onClose: () => void;

    onSave: (
        scheduleId: number | null,
        input: ScheduleInput
    ) => Promise<void> | void;

    onDelete: (
        scheduleId: number
    ) => Promise<void> | void;
}

type PendingAction = "SAVE" | "DELETE" | null;

type ConfirmAction =
    | "CLOSE"
    | "CANCEL_EDIT"
    | "DELETE"
    | null;

/**
 * 일정 등록 / 상세 조회 / 수정 모달
 */
export default function ScheduleModal({
                                          state,
                                          createScopes,
                                          onClose,
                                          onSave,
                                          onDelete
                                      }: ScheduleModalProps) {
    const titleId = useId();

    const dialogRef =
        useRef<HTMLDivElement>(null);

    const pendingRef = useRef(false);

    const isWorkspaceActive =
        useWorkspaceTabActive();

    const original = state.mode === "VIEW"
        ? state.schedule
        : undefined;

    const [mode, setMode] =
        useState<ScheduleModalMode>(state.mode);

    const [initialValues] =
        useState<ScheduleFormValues>(
            () =>
                state.mode === "CREATE"
                    ? createScheduleFormValues(
                        state.selection,
                        createScopes
                    )
                    : getScheduleFormValues(
                        state.schedule
                    )
        );

    const [values, setValues] =
        useState<ScheduleFormValues>(initialValues);

    const [pendingAction, setPendingAction] =
        useState<PendingAction>(null);

    const [confirmAction, setConfirmAction] =
        useState<ConfirmAction>(null);

    const [error, setError] = useState("");

    const isView = mode === "VIEW";
    const isCreate = mode === "CREATE";

    const isSaving = pendingAction !== null;

    const scopes = original
        ? [getScheduleDetailScope(original)]
        : createScopes;

    const isDirty =
        !isView &&
        JSON.stringify(values) !==
        JSON.stringify(initialValues);

    const canUpdate =
        original?.access.can_update === true;

    const canDelete =
        original?.access.can_delete === true;

    const canSave = isCreate
        ? createScopes.length > 0
        : mode === "EDIT" && canUpdate;

    /**
     * 미저장 변경사항 및 저장 상태를 Workspace에 전달
     */
    useWorkspaceTabStatus({
        isDirty,
        isSaving
    });

    /**
     * 현재 활성화된 모달에 포커스 설정
     */
    useEffect(() => {
        if (isWorkspaceActive) {
            dialogRef.current?.focus();
        }
    }, [isWorkspaceActive, mode, confirmAction]);

    /**
     * 폼 데이터 변경
     */
    function handleChange(
        patch: Partial<ScheduleFormValues>
    ) {
        if (isView || pendingRef.current) {
            return;
        }

        setValues((current) => ({
            ...current,
            ...patch
        }));

        setError("");
    }

    /**
     * 모달 종료 요청
     */
    function requestClose() {
        if (pendingRef.current) {
            return;
        }

        if (isDirty) {
            setConfirmAction("CLOSE");
            return;
        }

        onClose();
    }

    /**
     * 수정 취소 후 조회 상태 복귀
     */
    function returnToView() {
        setValues(initialValues);
        setMode("VIEW");
        setError("");
        setConfirmAction(null);
    }

    /**
     * 취소 버튼 처리
     */
    function handleCancel() {
        if (pendingRef.current) {
            return;
        }

        if (mode === "EDIT") {
            if (isDirty) {
                setConfirmAction("CANCEL_EDIT");
            } else {
                returnToView();
            }

            return;
        }

        requestClose();
    }

    /**
     * 일정 등록 및 수정
     */
    async function handleSave(
        event: FormEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (
            !canSave ||
            pendingRef.current ||
            confirmAction !== null
        ) {
            return;
        }

        if (mode === "EDIT" && !isDirty) {
            return;
        }

        pendingRef.current = true;

        setPendingAction("SAVE");
        setError("");

        try {
            const input = buildScheduleInput(
                values,
                scopes,
                original
            );

            await onSave(
                original?.schedule_id ?? null,
                input
            );

            onClose();
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "일정 저장 중 오류가 발생했습니다."
            );
        } finally {
            pendingRef.current = false;
            setPendingAction(null);
        }
    }

    /**
     * 일정 삭제
     */
    async function handleDelete() {
        if (
            !original ||
            !isView ||
            !canDelete ||
            pendingRef.current
        ) {
            return;
        }

        pendingRef.current = true;

        setConfirmAction(null);
        setPendingAction("DELETE");
        setError("");

        try {
            await onDelete(original.schedule_id);

            onClose();
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "일정 삭제 중 오류가 발생했습니다."
            );
        } finally {
            pendingRef.current = false;
            setPendingAction(null);
        }
    }

    /**
     * 삭제 또는 변경 내용 폐기 확인
     */
    function handleConfirm() {
        switch (confirmAction) {
            case "CLOSE":
                onClose();
                break;

            case "CANCEL_EDIT":
                returnToView();
                break;

            case "DELETE":
                void handleDelete();
                break;
        }
    }

    /**
     * ESC 닫기 및 Tab 키 포커스 순환
     */
    function handleKeyDown(
        event: KeyboardEvent<HTMLDivElement>
    ) {
        if (!isWorkspaceActive) {
            return;
        }

        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();

            if (pendingRef.current) {
                return;
            }

            if (confirmAction) {
                setConfirmAction(null);
                return;
            }

            requestClose();
            return;
        }

        if (event.key !== "Tab") {
            return;
        }

        const dialog = dialogRef.current;

        if (!dialog) {
            return;
        }

        const elements = Array.from(
            dialog.querySelectorAll<HTMLElement>(
                "button, input, select, textarea, " +
                "a[href], [tabindex='0']"
            )
        ).filter(
            (element) =>
                !element.matches(":disabled") &&
                element.tabIndex >= 0 &&
                element.getClientRects().length > 0
        );

        const first = elements[0];
        const last = elements[elements.length - 1];

        if (!first || !last) {
            event.preventDefault();
            dialog.focus();
            return;
        }

        const current = document.activeElement;

        if (current === dialog) {
            event.preventDefault();

            if (event.shiftKey) {
                last.focus();
            } else {
                first.focus();
            }

            return;
        }

        if (event.shiftKey && current === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && current === last) {
            event.preventDefault();
            first.focus();
        }
    }

    // 비활성 탭에서는 모달 UI만 숨기고 상태는 유지
    if (!isWorkspaceActive) {
        return null;
    }

    const title = isCreate
        ? "일정 등록"
        : mode === "EDIT"
            ? "일정 수정"
            : "일정 상세";

    return (
        <div className="schedule-modal-overlay">
            <div
                ref={dialogRef}
                className="schedule-modal-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-busy={isSaving}
                tabIndex={-1}
                onKeyDown={handleKeyDown}
            >
                {/* 모달 헤더 */}
                <header className="schedule-modal-header">
                    <h2 id={titleId}>
                        {title}
                    </h2>

                    <button
                        type="button"
                        className="schedule-modal-close"
                        aria-label="모달 닫기"
                        disabled={isSaving}
                        onClick={requestClose}
                    >
                        <X size={20} />
                    </button>
                </header>

                <form
                    className="schedule-modal-form"
                    onSubmit={handleSave}
                >
                    {/* 모달 본문 */}
                    <div className="schedule-modal-body">
                        {original && (
                            <div className="schedule-author">
                                작성자: {original.employee_name}
                            </div>
                        )}

                        <ScheduleForm
                            values={values}
                            scopes={scopes}
                            readOnly={isView}
                            disabled={
                                isSaving ||
                                confirmAction !== null
                            }
                            scopeLocked={!isCreate}
                            onChange={handleChange}
                        />

                        {error && (
                            <div
                                className="schedule-modal-error"
                                role="alert"
                            >
                                {error}
                            </div>
                        )}

                        {confirmAction && (
                            <div
                                className="schedule-modal-confirm"
                                role="alert"
                            >
                                {confirmAction === "DELETE"
                                    ? "선택한 일정을 삭제하시겠습니까?"
                                    : "변경 내용을 저장하지 않고 종료하시겠습니까?"}
                            </div>
                        )}
                    </div>

                    {/* 모달 하단 버튼 */}
                    <footer className="schedule-modal-footer">
                        {confirmAction ? (
                            <>
                                <button
                                    type="button"
                                    className="schedule-action-secondary"
                                    onClick={() =>
                                        setConfirmAction(null)
                                    }
                                >
                                    취소
                                </button>

                                <button
                                    type="button"
                                    className="schedule-action-danger"
                                    onClick={handleConfirm}
                                >
                                    {confirmAction === "DELETE"
                                        ? "삭제"
                                        : "변경 취소"}
                                </button>
                            </>
                        ) : isView ? (
                            <>
                                {canDelete && (
                                    <button
                                        type="button"
                                        className="schedule-action-danger schedule-action-left"
                                        disabled={isSaving}
                                        onClick={() =>
                                            setConfirmAction("DELETE")
                                        }
                                    >
                                        {pendingAction === "DELETE"
                                            ? "삭제 중..."
                                            : "삭제"}
                                    </button>
                                )}

                                <button
                                    type="button"
                                    className="schedule-action-secondary"
                                    disabled={isSaving}
                                    onClick={requestClose}
                                >
                                    닫기
                                </button>

                                {canUpdate && (
                                    <button
                                        type="button"
                                        className="schedule-action-primary"
                                        onClick={() => {
                                            setError("");
                                            setMode("EDIT");
                                        }}
                                        disabled={isSaving}
                                    >
                                        수정
                                    </button>
                                )}
                            </>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    className="schedule-action-secondary"
                                    disabled={isSaving}
                                    onClick={handleCancel}
                                >
                                    취소
                                </button>

                                <button
                                    type="submit"
                                    className="schedule-action-primary"
                                    disabled={
                                        !canSave ||
                                        isSaving ||
                                        (
                                            mode === "EDIT" &&
                                            !isDirty
                                        )
                                    }
                                >
                                    {pendingAction === "SAVE"
                                        ? "저장 중..."
                                        : "저장"}
                                </button>
                            </>
                        )}
                    </footer>
                </form>
            </div>
        </div>
    );
}