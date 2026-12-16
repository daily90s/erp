import { createApiError } from "@/lib/api-error";

import type {
    ScheduleQuery,
    ScheduleInput,
    ScheduleListItem,
    ScheduleDetailItem,
} from "@/features/schedules/types";

import type {
    ScheduleScopeOption,
} from "@/features/schedules/schedule-form";


/**
 * 일정 목록 API 응답 데이터
 */
export interface ScheduleListResult {
    schedules: ScheduleListItem[];
    createScopes: ScheduleScopeOption[];
}


/**
 * 일정 관리 공통 API 요청
 */
async function requestScheduleApi<T>(
    url: string,
    fallbackMessage: string,
    options?: RequestInit,
): Promise<T> {

    const response = await fetch(
        url,
        {
            ...options,
            cache: "no-store",
        },
    );

    if (!response.ok) {
        throw await createApiError(
            response,
            fallbackMessage,
        );
    }

    const result: {
        success?: boolean;
        data?: T;
        message?: string;
    } = await response.json();

    if (
        !result.success ||
        result.data === undefined
    ) {
        throw new Error(
            result.message || fallbackMessage,
        );
    }

    return result.data;
}


/**
 * 일정 목록 조회
 */
export async function getSchedulesApi(
    query: ScheduleQuery,
    signal?: AbortSignal,
): Promise<ScheduleListResult> {

    const params = new URLSearchParams();

    params.set("start_dt", query.start_dt);
    params.set("end_dt", query.end_dt);

    if (query.schedule_types !== undefined) {
        params.set(
            "schedule_types",
            query.schedule_types.join(","),
        );
    }

    return requestScheduleApi<ScheduleListResult>(
        `/api/schedules?${params.toString()}`,
        "일정 목록 조회에 실패했습니다.",
        {
            signal,
        },
    );
}


/**
 * 일정 상세 조회
 */
export async function getScheduleDetailApi(
    scheduleId: number,
    signal?: AbortSignal,
): Promise<ScheduleDetailItem> {

    return requestScheduleApi<ScheduleDetailItem>(
        `/api/schedules/${scheduleId}`,
        "일정 상세 조회에 실패했습니다.",
        {
            signal,
        },
    );
}


/**
 * 일정 등록
 */
export async function createScheduleApi(
    input: ScheduleInput,
): Promise<ScheduleDetailItem> {

    return requestScheduleApi<ScheduleDetailItem>(
        "/api/schedules",
        "일정 등록에 실패했습니다.",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(input),
        },
    );
}


/**
 * 일정 수정
 */
export async function updateScheduleApi(
    scheduleId: number,
    input: ScheduleInput,
): Promise<ScheduleDetailItem> {

    return requestScheduleApi<ScheduleDetailItem>(
        `/api/schedules/${scheduleId}`,
        "일정 수정에 실패했습니다.",
        {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(input),
        },
    );
}


/**
 * 일정 삭제
 */
export async function deleteScheduleApi(
    scheduleId: number,
): Promise<void> {

    await requestScheduleApi<null>(
        `/api/schedules/${scheduleId}`,
        "일정 삭제에 실패했습니다.",
        {
            method: "DELETE",
        },
    );
}