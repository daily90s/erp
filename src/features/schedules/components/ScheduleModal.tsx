"use client";

import {
    useCommonCodes,
} from "@/features/common-codes/CommonCodeProvider";

import Button from "@/components/common/Button";
import Select from "@/components/common/Select";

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
import ScheduleAttendeeFields, { type LoadScheduleAttendees } from "./ScheduleAttendeeFields";

import type {
    ScheduleInput,
    ScheduleModalMode,
    ScheduleAttendeeResponse
} from "@/features/schedules/types";
import { SCHEDULE_TYPES } from "@/features/schedules/types";

import {
    buildScheduleInput,
    buildScheduleReminderInput,
    createScheduleFormValues,
    getScheduleFormValues,
    getScheduleDetailScope,
    getScheduleScopeKey,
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

import {
    getKoreanDateKey
} from "@/features/schedules/calendar-utils";


interface ScheduleModalProps {
    state: ScheduleModalState;
    createScopes: readonly ScheduleScopeOption[];

    onClose: () => void;

    onSave: (
        scheduleId: number | null,
        input: ScheduleInput,
        originalStartDt?: string
    ) => Promise<void> | void;

    onDelete: (
        scheduleId: number,
        originalStartDt?: string
    ) => Promise<void> | void;

    onLoadAttendees?: LoadScheduleAttendees;
    onRespond?: (
        scheduleId: number, status: ScheduleAttendeeResponse, originalStartDt?: string
    ) => Promise<void>;
    recurrenceEnabled?: boolean;
}

type PendingAction = "SAVE" | "DELETE" | "RESPONSE" | null;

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
                                          onDelete,
                                          onLoadAttendees,
                                          onRespond,
                                          recurrenceEnabled = true
                                      }: ScheduleModalProps) {
    // 공통코드에 등록된 화면 표시 명칭 조회
    const { label } = useCommonCodes();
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

    const [initialValues, setInitialValues] =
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

    // 반복 회차에서 기본값은 이번 회차만 수정/삭제하는 방식
    const [editScope, setEditScope] = useState<"ONE" | "SERIES">("ONE");
    const isOccurrence = original?.original_start_dt !== undefined;
    const selectedOccurrence = isOccurrence && editScope === "ONE"
        ? original?.original_start_dt : undefined;
    const editingSingle = mode === "EDIT" && selectedOccurrence !== undefined;

    // 반복 설정 변경 여부
    const recurrenceChanged =
        JSON.stringify(values.recurrence) !==
        JSON.stringify(initialValues.recurrence);

    // 반복 안 함으로 변경 여부
    const recurrenceDisabled =
        mode === "EDIT" &&
        initialValues.recurrence !== null &&
        values.recurrence === null;

    // 전체 반복 설정만 변경하는 경우
    const updateRecurrenceOnly =
        (editingSingle && recurrenceChanged) ||
        recurrenceDisabled;

    const editOriginal = original && isOccurrence && editScope === "SERIES" && original.series
        ? { ...original, ...original.series, original_start_dt: undefined }
        : original;

    const isView = mode === "VIEW";
    const isCreate = mode === "CREATE";

    const isSaving = pendingAction !== null;

    const scopes = original
        ? [getScheduleDetailScope(original)]
        : createScopes;

    const selectedScope = scopes.find(item => getScheduleScopeKey(item) === values.scopeKey);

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
        const restored = original ? getScheduleFormValues(original) : initialValues;
        setInitialValues(restored);
        setValues(restored);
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
            /**
             * 전체 반복 설정 변경
             *
             * 최초 등록 일정의 내용과 참석자는 유지한다.
             * 반복 설정 및 전체 일정 알림 설정만 함께 변경할 수 있다.
             */
            if (updateRecurrenceOnly) {
                const contentChanged =
                    JSON.stringify({
                        ...values,
                        recurrence: null,
                        reminderMinutes: null
                    }) !==
                    JSON.stringify({
                        ...initialValues,
                        recurrence: null,
                        reminderMinutes: null
                    });

                if (contentChanged) {
                    throw new Error(
                        "일정 내용과 반복 설정은 각각 저장해 주세요."
                    );
                }

                const series =
                    original?.series ??
                    (isOccurrence ? undefined : original);

                if (!original || !series) {
                    throw new Error(
                        "최초 등록 일정 정보를 확인할 수 없습니다."
                    );
                }

                const input: ScheduleInput = {
                    schedule_type: series.schedule_type,
                    department_id: series.department_id,
                    schedule_title: series.schedule_title,
                    start_dt: series.start_dt,
                    end_dt: series.end_dt,
                    is_all_day: series.is_all_day,
                    location: series.location,
                    description: series.description,
                    color_code: series.color_code,
                    recurrence: values.recurrence,

                    // 반복 해제 시에도 최초 등록 일정의 알림 설정은 유지한다.
                    // 전체 반복 일정에서 알림 시간을 변경했다면 함께 반영한다.
                    ...buildScheduleReminderInput(
                        values.reminderMinutes,
                        series
                    )
                };

                await onSave(
                    original.schedule_id,
                    input
                );

                onClose();
                return;
            }

            /**
             * 일반 일정 등록 및 수정
             */
            const input = buildScheduleInput(
                editingSingle
                    ? {
                        ...values,
                        recurrence: null
                    }
                    : values,
                scopes,
                editOriginal
            );

            // 개별 회차 수정 시 반복 설정, 참석자 및 공통 알림 설정 유지
            if (editingSingle) {
                delete input.recurrence;
                delete input.attendee_ids;
                delete input.reminder_minutes;
            } else if (!onLoadAttendees) {
                delete input.attendee_ids;
            }

            await onSave(
                original?.schedule_id ?? null,
                input,
                selectedOccurrence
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
            await onDelete(original.schedule_id, selectedOccurrence);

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
     * 일정 수정 폼 초기화
     */
    function beginEdit() {
        if (!editOriginal) {
            return;
        }

        const next = getScheduleFormValues(editOriginal);

        setInitialValues(next);
        setValues(next);
        setError("");
        setMode("EDIT");
    }

    /** 참석자는 자신의 응답만 변경한다. */
    async function handleRespond(status: ScheduleAttendeeResponse) {
        if (!original || !onRespond || !original.can_respond || !isView ||
            pendingRef.current || confirmAction) return;
        pendingRef.current = true;
        setPendingAction("RESPONSE");
        setError("");
        try {
            await onRespond(original.schedule_id, status, original.original_start_dt);
            onClose();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "참석 응답에 실패했습니다.");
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

                        {isView && isOccurrence && (canUpdate || canDelete) && (
                            <label className="schedule-form-field schedule-edit-scope">
                                <span>수정·삭제 범위</span>
                                <Select value={editScope} disabled={isSaving || confirmAction !== null}
                                    onChange={event => setEditScope(event.target.value === "SERIES" ? "SERIES" : "ONE")}>
                                    <option value="ONE">이번 일정만</option>
                                    {original?.series && <option value="SERIES">전체 반복 일정</option>}
                                </Select>
                            </label>
                        )}

                        {mode === "EDIT" && isOccurrence && (
                            <div className="schedule-author">
                                {editingSingle ? "이번 일정 수정" : "전체 반복 일정 수정"}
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
                            showRecurrence={recurrenceEnabled}
                            reminderLocked={editingSingle}
                            recurrenceStartDate={
                                editingSingle && original?.series
                                    ? getKoreanDateKey(
                                        new Date(original.series.start_dt)
                                    )
                                    : undefined
                            }
                            onChange={handleChange}
                        />

                        {/* 반복 설정 변경 안내 */}
                        {updateRecurrenceOnly && (
                            <div className="schedule-modal-confirm">
                                {recurrenceDisabled
                                    ? "최초 등록 일정만 유지하고 나머지 반복 일정을 삭제합니다."
                                    : "변경한 반복 설정은 전체 반복 일정에 적용됩니다."}
                            </div>
                        )}

                        {!isView && !editingSingle && selectedScope &&
                            selectedScope.schedule_type !== SCHEDULE_TYPES.PERSONAL &&
                            onLoadAttendees && (
                            <ScheduleAttendeeFields
                                key={values.scopeKey}
                                scheduleType={selectedScope.schedule_type}
                                departmentId={selectedScope.department_id}
                                selectedIds={values.attendeeIds}
                                initialOptions={original?.attendees ?? []}
                                disabled={isSaving || confirmAction !== null}
                                loadOptions={onLoadAttendees}
                                onChange={ids => handleChange({ attendeeIds: ids })}
                            />
                        )}

                        {isView && original?.attendees && original.attendees.length > 0 && (
                            <div className="schedule-attendee-summary">
                                <strong>참석자 ({original.attendees.length}명)</strong>
                                {original.attendees.map(item => (
                                    <div key={item.employee_id}>
                                        <span>{item.employee_name}{item.is_self ? " (나)" : ""}</span>
                                        {item.response_status !== null && (
                                            <span>{label("SCHEDULE_ATTENDEE_STATUS", item.response_status)}</span>
                                        )}
                                    </div>
                                ))}
                                {original.can_respond && onRespond && (
                                    <div className="schedule-response-actions">
                                        <Button type="button" variant="primary"
                                            disabled={isSaving || confirmAction !== null || original.my_response_status === "ACCEPTED"}
                                            onClick={() => void handleRespond("ACCEPTED")}>참석</Button>
                                        <Button type="button" variant="secondary"
                                            disabled={isSaving || confirmAction !== null || original.my_response_status === "DECLINED"}
                                            onClick={() => void handleRespond("DECLINED")}>불참</Button>
                                    </div>
                                )}
                            </div>
                        )}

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
                                    ? (isOccurrence
                                        ? editScope === "ONE"
                                            ? "이번 일정만 삭제하시겠습니까?"
                                            : "전체 반복 일정과 참석 응답을 삭제하시겠습니까?"
                                        : "선택한 일정을 삭제하시겠습니까?")
                                    : "변경 내용을 저장하지 않고 종료하시겠습니까?"}
                            </div>
                        )}
                    </div>

                    {/* 모달 하단 버튼 */}
                    <footer className="schedule-modal-footer">
                        {confirmAction ? (
                            <>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    onClick={() =>
                                        setConfirmAction(null)
                                    }
                                >
                                    취소
                                </Button>

                                <Button
                                    type="button"
                                    variant="danger-solid"
                                    onClick={handleConfirm}
                                >
                                    {confirmAction === "DELETE"
                                        ? "삭제"
                                        : "변경 취소"}
                                </Button>
                            </>
                        ) : isView ? (
                            <>
                                {canDelete && (
                                    <Button
                                        type="button"
                                        variant="danger-solid" className="schedule-action-left"
                                        disabled={isSaving}
                                        onClick={() =>
                                            setConfirmAction("DELETE")
                                        }
                                    >
                                        {pendingAction === "DELETE"
                                            ? "삭제 중..."
                                            : "삭제"}
                                    </Button>
                                )}

                                <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={isSaving}
                                    onClick={requestClose}
                                >
                                    닫기
                                </Button>

                                {canUpdate && (
                                    <Button
                                        type="button"
                                        variant="primary"
                                        onClick={beginEdit}
                                        disabled={isSaving}
                                    >
                                        수정
                                    </Button>
                                )}
                            </>
                        ) : (
                            <>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={isSaving}
                                    onClick={handleCancel}
                                >
                                    취소
                                </Button>

                                <Button
                                    type="submit"
                                    variant="primary"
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
                                </Button>
                            </>
                        )}
                    </footer>
                </form>
            </div>
        </div>
    );
}
