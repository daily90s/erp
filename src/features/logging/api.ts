import {
    createApiError,
} from "@/lib/api-error";

import type {
    LogList,
    LogQuery,
} from "./types";

/**
 * 로그 관리 화면에서 사용하는 조회 조건
 *
 * 다음 페이지 커서는 서버가 제공한 문자열을 그대로 전달합니다.
 */
export type LogListInput = Omit<LogQuery, "cursor"> & {
    cursor?: string | null;
};

/**
 * 시스템 로그 조회 API 호출
 *
 * 검색 조건 변경, 탭 종료 시 AbortSignal을 사용해
 * 이전 요청의 응답이 화면에 반영되지 않도록 처리할 수 있습니다.
 */
export async function getSystemLogsApi(
    input: LogListInput,
    signal?: AbortSignal
): Promise<LogList> {
    const params = new URLSearchParams({
        date: input.date,
        process: input.process,
        category: input.category,
        level: input.level,
        limit: String(input.limit),
    });

    if (input.requestId) {
        params.set(
            "requestId",
            input.requestId
        );
    }

    if (input.keyword) {
        params.set(
            "keyword",
            input.keyword
        );
    }

    if (input.cursor) {
        params.set(
            "cursor",
            input.cursor
        );
    }

    const response = await fetch(
        "/api/logs?" + params.toString(),
        {
            method: "GET",
            cache: "no-store",
            signal,
        }
    );

    if (!response.ok) {
        throw await createApiError(
            response,
            "시스템 로그를 조회하지 못했습니다."
        );
    }

    const result = await response.json() as {
        success: boolean;
        data?: LogList;
    };

    if (!result.success || !result.data) {
        throw new Error("로그 조회 응답이 올바르지 않습니다.");
    }

    return result.data;
}
