"use client";

import {
    useCommonCodes,
} from "@/features/common-codes/CommonCodeProvider";

import LoadingState from "@/components/common/LoadingState";
import PageHeader from "@/components/common/PageHeader";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from "react";

import ScheduleCalendar from "./ScheduleCalendar";
import ScheduleModal from "./ScheduleModal";

import {
    SCHEDULE_TYPES,
    type ScheduleType,
    type ScheduleInput,
    type ScheduleQuery,
    type ScheduleSelection,
    type ScheduleAttendeeResponse,
    type ScheduleAttendeeOption
} from "@/features/schedules/types";

import type {
    ScheduleCalendarItem
} from "@/features/schedules/calendar-utils";

import type {
    ScheduleScopeOption,
    ScheduleModalDetail,
    ScheduleModalState
} from "@/features/schedules/schedule-form";

import { getHolidaysApi } from "@/features/holidays/api";
import type { Holiday } from "@/features/holidays/types";
import { getKoreanDateKey } from "@/features/schedules/calendar-utils";

/**
 * 일정 구분 필터
 */
type ScheduleFilter = "ALL" | ScheduleType;

const FILTER_OPTIONS: {
    value: ScheduleFilter;
    label: string;
}[] = [
    { value: "ALL", label: "전체" },
    { value: SCHEDULE_TYPES.PERSONAL, label: "개인" },
    { value: SCHEDULE_TYPES.DEPARTMENT, label: "부서" },
    { value: SCHEDULE_TYPES.COMPANY, label: "전사" }
];

/**
 * 캘린더 및 일정 구분 필터링 대상
 */
type ScheduleManagementItem = ScheduleCalendarItem & {
    schedule_type: ScheduleType;
};

interface ScheduleManagementProps {
    schedules: readonly ScheduleManagementItem[];
    createScopes: readonly ScheduleScopeOption[];

    loading?: boolean;
    loadError?: string;

    onQueryChange?: (
        query: ScheduleQuery
    ) => void;

    onLoadDetail: (
        scheduleId: number,
        originalStartDt?: string
    ) => Promise<ScheduleModalDetail> | ScheduleModalDetail;

    onSave: (
        scheduleId: number | null,
        input: ScheduleInput,
        originalStartDt?: string
    ) => Promise<void> | void;

    onDelete: (
        scheduleId: number,
        originalStartDt?: string
    ) => Promise<void> | void;

    onLoadAttendees?: (
        type: ScheduleType, departmentId: number | null,
        search: string, signal?: AbortSignal
    ) => Promise<ScheduleAttendeeOption[]>;
    onRespond?: (
        scheduleId: number, status: ScheduleAttendeeResponse,
        originalStartDt?: string
    ) => Promise<void>;
    recurrenceEnabled?: boolean;
}

/**
 * 일정 관리 공통 화면
 *
 * 캘린더, 조회 조건 및 일정 모달을 관리한다.
 * 실제 데이터 조회 및 변경은 상위에서 처리한다.
 */
export default function ScheduleManagement({
                                               schedules,
                                               createScopes,
                                               loading = false,
                                               loadError = "",
                                               onQueryChange,
                                               onLoadDetail,
                                               onSave,
                                               onDelete,
                                               onLoadAttendees,
                                               onRespond,
                                               recurrenceEnabled = true
                                           }: ScheduleManagementProps) {
    // 공통코드에 등록된 화면 표시 명칭 조회
    const { label } = useCommonCodes();
    const [filter, setFilter] =
        useState<ScheduleFilter>("ALL");

    const [range, setRange] =
        useState<ScheduleQuery | null>(null);

    const [holidayResult, setHolidayResult] = useState<{
        range: ScheduleQuery;
        holidays: Holiday[];
        error: string;
    } | null>(null);

    const [modal, setModal] =
        useState<ScheduleModalState | null>(null);

    const [detailLoading, setDetailLoading] =
        useState(false);

    const [detailError, setDetailError] =
        useState("");

    /**
     * 이전 상세 조회 요청 응답 반영 방지
     */
    const detailRequestIdRef = useRef(0);

    const canCreate = createScopes.length > 0;

    useEffect(() => {
        return () => {
            detailRequestIdRef.current += 1;
        };
    }, []);

    /**
     * 서버 조회 조건
     */
    const query = useMemo<ScheduleQuery | null>(
        () => {
            if (!range) {
                return null;
            }

            return {
                start_dt: range.start_dt,
                end_dt: range.end_dt,

                ...(filter !== "ALL"
                    ? { schedule_types: [filter] }
                    : {})
            };
        },
        [range, filter]
    );

    /**
     * 조회 조건 변경 시 상위 컴포넌트에 전달
     */
    useEffect(() => {
        if (query && onQueryChange) {
            onQueryChange(query);
        }
    }, [query, onQueryChange]);

    /**
     * 캘린더 표시 기간에 해당하는 공휴일 조회
     */
    useEffect(() => {
        if (!range) {
            return;
        }

        const controller = new AbortController();

        const start = getKoreanDateKey(
            new Date(range.start_dt)
        );

        const end = getKoreanDateKey(
            new Date(range.end_dt)
        );

        getHolidaysApi(start, end, controller.signal)
            .then((holidays) => {
                if (!controller.signal.aborted) {
                    setHolidayResult({
                        range,
                        holidays,
                        error: ""
                    });
                }
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setHolidayResult({
                        range,
                        holidays: [],
                        error: "공휴일 조회에 실패했습니다."
                    });
                }
            });

        return () => controller.abort();
    }, [range]);

    const currentHolidayResult =
        holidayResult && holidayResult.range === range
            ? holidayResult
            : null;

    /**
     * 현재 일정 구분에 해당하는 일정만 표시
     */
    const visibleSchedules = useMemo(
        () =>
            filter === "ALL"
                ? schedules
                : schedules.filter(
                    (item) =>
                        item.schedule_type === filter
                ),
        [schedules, filter]
    );

    /**
     * 캘린더 표시 기간 변경
     */
    const handleRangeChange = useCallback(
        (nextRange: ScheduleQuery) => {
            setRange((current) => {
                if (
                    current?.start_dt === nextRange.start_dt &&
                    current?.end_dt === nextRange.end_dt
                ) {
                    return current;
                }

                return {
                    start_dt: nextRange.start_dt,
                    end_dt: nextRange.end_dt
                };
            });
        },
        []
    );

    /**
     * 일정 구분 필터 변경
     */
    function handleFilterChange(
        nextFilter: ScheduleFilter
    ) {
        if (nextFilter === filter) {
            return;
        }

        detailRequestIdRef.current += 1;

        setDetailLoading(false);
        setDetailError("");
        setFilter(nextFilter);
    }

    /**
     * 일정 등록
     */
    const handleCreate = useCallback(
        (selection: ScheduleSelection) => {
            if (!canCreate) {
                return;
            }

            detailRequestIdRef.current += 1;

            setDetailLoading(false);
            setDetailError("");

            setModal({
                mode: "CREATE",
                selection
            });
        },
        [canCreate]
    );

    /**
     * 일정 상세 조회
     */
    const handleEventClick = useCallback(
        async (scheduleId: number, originalStartDt?: string) => {
            const requestId =
                ++detailRequestIdRef.current;

            setDetailLoading(true);
            setDetailError("");

            try {
                const schedule =
                    await onLoadDetail(scheduleId, originalStartDt);

                if (
                    requestId !==
                    detailRequestIdRef.current
                ) {
                    return;
                }

                if (
                    schedule.schedule_id !== scheduleId ||
                    schedule.original_start_dt !== originalStartDt
                ) {
                    throw new Error(
                        "일정 조회 정보가 일치하지 않습니다."
                    );
                }

                setModal({
                    mode: "VIEW",
                    schedule
                });
            } catch (error) {
                if (
                    requestId !==
                    detailRequestIdRef.current
                ) {
                    return;
                }

                setDetailError(
                    error instanceof Error
                        ? error.message
                        : "일정 상세 조회 중 오류가 발생했습니다."
                );
            } finally {
                if (
                    requestId ===
                    detailRequestIdRef.current
                ) {
                    setDetailLoading(false);
                }
            }
        },
        [onLoadDetail]
    );

    /**
     * 모달 종료
     */
    function handleClose() {
        detailRequestIdRef.current += 1;

        setDetailLoading(false);
        setModal(null);
    }

    return (
        <div className="schedule-management">

            {/* 페이지 헤더 */}
            <PageHeader
                title="일정 관리"
                className="schedule-management-header"
                actions={
                    <div
                        className="schedule-filter-bar"
                        role="group"
                        aria-label="일정 구분 필터"
                    >
                        {FILTER_OPTIONS.map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                className={
                                    `schedule-filter-button ${
                                        filter === item.value
                                            ? "is-selected"
                                            : ""
                                    }`
                                }
                                aria-pressed={
                                    filter === item.value
                                }
                                onClick={() =>
                                    handleFilterChange(item.value)
                                }
                            >
                                {item.value === "ALL" ? item.label : label("SCHEDULE_TYPE", item.value)}
                            </button>
                        ))}
                    </div>
                }
            />

            {/* 조회 오류 */}
            {(loadError || detailError) && (
                <div
                    className="schedule-management-error"
                    role="alert"
                >
                    {detailError || loadError}
                </div>
            )}

            {/* 공휴일 조회 오류 */}
            {currentHolidayResult?.error && (
                <div
                    className="schedule-management-error"
                    role="alert"
                >
                    {currentHolidayResult.error}
                </div>
            )}

            {/* 조회 진행 상태 */}
            {(loading || detailLoading) && (
                <LoadingState
                    className="schedule-management-loading"
                    message={detailLoading
                        ? "일정 상세 정보를 조회하고 있습니다."
                        : "일정 목록을 조회하고 있습니다."}
                />
            )}

            {/* 캘린더 */}
            <ScheduleCalendar
                schedules={visibleSchedules}
                canCreate={canCreate}
                onCreate={handleCreate}
                onEventClick={handleEventClick}
                onRangeChange={handleRangeChange}
                holidays={currentHolidayResult?.holidays ?? []}
            />

            {/* 일정 모달 */}
            {modal && (
                <ScheduleModal
                    key={
                        modal.mode === "CREATE"
                            ? "create"
                            : `schedule-${modal.schedule.schedule_id}-${modal.schedule.original_start_dt ?? "single"}`
                    }
                    state={modal}
                    createScopes={createScopes}
                    onClose={handleClose}
                    onSave={onSave}
                    onDelete={onDelete}
                    onLoadAttendees={onLoadAttendees}
                    onRespond={onRespond}
                    recurrenceEnabled={recurrenceEnabled}
                />
            )}
        </div>
    );
}
