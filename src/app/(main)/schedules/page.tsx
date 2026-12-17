"use client";

import {
    useCallback,
    useEffect,
    useState,
} from "react";

import {
    useAuth,
} from "@/components/providers/AuthProvider";

import ScheduleManagement
    from "@/features/schedules/components/ScheduleManagement";

import {
    getSchedulesApi,
    getScheduleDetailApi,
    createScheduleApi,
    updateScheduleApi,
    deleteScheduleApi,
    getScheduleAttendeeOptionsApi,
    respondToScheduleApi,
    type ScheduleListResult,
} from "@/features/schedules/api";

import {
    SCHEDULE_MENU_CODE,
    SCHEDULE_PERMISSION_CODES,
} from "@/features/schedules/schedule-policy";

import type {
    ScheduleInput,
    ScheduleQuery,
    ScheduleAttendeeResponse,
} from "@/features/schedules/types";

import type {
    ScheduleModalDetail,
} from "@/features/schedules/schedule-form";

import {
    useEvent,
} from "@/components/providers/EventProvider";

import {
    ERP_EVENT_TYPES,
} from "@/lib/events/types";


/**
 * 인증된 일정 관리 화면 사용자
 */
type ScheduleAuthUser = NonNullable<
    ReturnType<typeof useAuth>["user"]
>;


/**
 * 일정 관리 화면 데이터
 */
interface SchedulePageData {
    user: ScheduleAuthUser;
    data: ScheduleListResult;
}


/**
 * 일정 관리 페이지 실제 API 연동
 */
function SchedulePageContent({
                                 user,
                             }: {
    user: ScheduleAuthUser;
}) {

    const {
        subscribe,
        connectionVersion,
    } = useEvent();

    const [result, setResult] =
        useState<SchedulePageData | null>(null);

    const [query, setQuery] =
        useState<ScheduleQuery | null>(null);

    const [loading, setLoading] =
        useState(true);

    const [loadError, setLoadError] =
        useState("");

    const [refreshVersion, setRefreshVersion] =
        useState(0);

    /**
     * 현재 인증 사용자에게 반환된 데이터만 사용
     */
    const data =
        result?.user === user
            ? result.data
            : undefined;


    /**
     * 캘린더 조회 조건 변경
     *
     * 동일 조건으로 인한 중복 API 호출 방지
     */
    const handleQueryChange = useCallback(
        (nextQuery: ScheduleQuery) => {

            setQuery(previous => {

                if (
                    previous &&
                    previous.start_dt === nextQuery.start_dt &&
                    previous.end_dt === nextQuery.end_dt &&
                    previous.schedule_types?.join(",") ===
                    nextQuery.schedule_types?.join(",")
                ) {
                    return previous;
                }

                return {
                    ...nextQuery,

                    ...(nextQuery.schedule_types !== undefined
                        ? {
                            schedule_types: [
                                ...nextQuery.schedule_types,
                            ],
                        }
                        : {}),
                };
            });
        },
        [],
    );


    /**
     * 일정 목록 조회
     *
     * - 조회 기간 변경
     * - 등록·수정·삭제 완료
     * - 인증 사용자 정보 갱신
     */
    useEffect(() => {

        if (!query) {
            return;
        }

        const controller = new AbortController();

        async function loadSchedules(
            currentQuery: ScheduleQuery,
        ) {

            setLoading(true);
            setLoadError("");

            try {
                const response = await getSchedulesApi(
                    currentQuery,
                    controller.signal,
                );

                if (controller.signal.aborted) {
                    return;
                }

                setResult({
                    user,
                    data: response,
                });

            } catch (error) {

                if (controller.signal.aborted) {
                    return;
                }

                setResult(null);

                setLoadError(
                    error instanceof Error
                        ? error.message
                        : "일정 목록 조회에 실패했습니다.",
                );

            } finally {

                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        }

        void loadSchedules(query);

        return () => {
            controller.abort();
        };

    }, [
        query,
        refreshVersion,
        user,
        connectionVersion,
    ]);


    /**
     * 일정 목록 재조회 요청
     */
    const refreshSchedules = useCallback(() => {

        setRefreshVersion(
            previous => previous + 1,
        );

    }, []);

    /**
     * 일정 변경 실시간 이벤트 구독
     *
     * SSE에서 일정 변경 알림을 수신하면
     * 현재 캘린더 조회 조건으로 일정을 다시 조회한다.
     */
    useEffect(() => {

        return subscribe(
            ERP_EVENT_TYPES.SCHEDULE_CHANGED,
            () => {
                refreshSchedules();
            },
        );

    }, [
        subscribe,
        refreshSchedules,
    ]);

    /**
     * 일정 상세 조회
     */
    const handleLoadDetail = useCallback(
        async (
            scheduleId: number,
            originalStartDt?: string,
        ): Promise<ScheduleModalDetail> => {

            return getScheduleDetailApi(scheduleId, undefined, originalStartDt);
        },
        [],
    );


    /**
     * 일정 등록 및 수정
     */
    const handleSave = useCallback(
        async (
            scheduleId: number | null,
            input: ScheduleInput,
            originalStartDt?: string,
        ): Promise<void> => {

            if (scheduleId === null) {

                await createScheduleApi(input);

            } else {

                await updateScheduleApi(
                    scheduleId,
                    input,
                    originalStartDt,
                );
            }

            refreshSchedules();
        },
        [refreshSchedules],
    );


    /**
     * 일정 삭제
     */
    const handleDelete = useCallback(
        async (
            scheduleId: number,
            originalStartDt?: string,
        ): Promise<void> => {

            await deleteScheduleApi(scheduleId, originalStartDt);

            refreshSchedules();
        },
        [refreshSchedules],
    );


    const handleRespond = useCallback(
        async (scheduleId: number, status: ScheduleAttendeeResponse, originalStartDt?: string) => {
            await respondToScheduleApi(scheduleId, status, originalStartDt);
            refreshSchedules();
        }, [refreshSchedules],
    );

    return (
        <ScheduleManagement
            schedules={data?.schedules ?? []}
            createScopes={data?.createScopes ?? []}
            loading={loading}
            loadError={loadError}
            onQueryChange={handleQueryChange}
            onLoadDetail={handleLoadDetail}
            onSave={handleSave}
            onDelete={handleDelete}
            onLoadAttendees={getScheduleAttendeeOptionsApi}
            onRespond={handleRespond}
        />
    );
}


/**
 * 일정 관리 페이지
 *
 * 로그인 인증 및 메뉴 접근,
 * 일정 조회 권한 검사
 */
export default function SchedulesPage() {

    const {
        user,
        loading,
        hasMenu,
        hasPermission,
    } = useAuth();

    if (!user && loading) {
        return (
            <div className="p-6">
                사용자 정보를 확인하고 있습니다.
            </div>
        );
    }

    if (
        !user ||
        !hasMenu(SCHEDULE_MENU_CODE) ||
        !hasPermission(
            SCHEDULE_PERMISSION_CODES.ACCESS,
        )
    ) {
        return (
            <div className="p-6">
                일정 관리 접근 권한이 없습니다.
            </div>
        );
    }

    return (
        <SchedulePageContent
            key={user.userId}
            user={user}
        />
    );
}
