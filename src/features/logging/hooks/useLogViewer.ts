"use client";

import {
    useEffect,
    useState,
} from "react";

import {
    getSystemLogsApi,
    type LogListInput,
} from "../api";

import {
    LOG_VIEWER_LIMITS,
} from "../policy";

import type {
    LogList,
} from "../types";

import {
    getTodayKoreanDate,
} from "../view-utils";

/** 화면의 검색 조건과 현재 페이지까지의 커서 이력 */
interface LogRequest {
    filters: LogListInput;
    cursors: (string | null)[];
}

/** 요청 객체에 대응하는 서버 조회 결과 또는 오류 */
interface LogResponse {
    request: LogRequest;
    data: LogList | null;
    error: string;
}

/** 검색 조건의 초기값 */
export function createDefaultLogFilters(): LogListInput {
    return {
        date: getTodayKoreanDate(),
        process: "all",
        category: "all",
        level: "all",
        requestId: "",
        keyword: "",
        limit: LOG_VIEWER_LIMITS.DEFAULT_PAGE_SIZE,
    };
}

/**
 * 로그 관리 화면 조회 상태
 *
 * - 검색 제출 시에만 새 조건 적용
 * - 커서를 이용한 이전 / 다음 페이지 이동
 * - 업무 탭 비활성화 및 종료 시 진행 중인 요청 취소
 * - 별도 자동 조회 타이머 및 전체 건수 산출 없음
 *
 * 완료된 요청의 결과가 현재 요청과 일치하는지 확인해
 * 이전 검색 결과가 새로운 검색 화면에 표시되지 않도록 합니다.
 */
export function useLogViewer(active: boolean) {
    const [draft, setDraft] = useState(
        createDefaultLogFilters
    );

    const [request, setRequest] = useState<LogRequest>(
        () => ({
            filters: draft,
            cursors: [null],
        })
    );

    const [response, setResponse] = useState<LogResponse | null>(
        null
    );

    const [selectedId, setSelectedId] = useState<string | null>(
        null
    );

    const currentResponse = response?.request === request
        ? response
        : null;

    const data = currentResponse?.data ?? null;

    const loading = currentResponse === null;

    /** 활성 상태에서 아직 완료되지 않은 요청만 실행합니다. */
    useEffect(() => {
        if (!active || currentResponse !== null) {
            return;
        }

        const controller = new AbortController();

        const cursor = request.cursors[
            request.cursors.length - 1
        ];

        void getSystemLogsApi(
            {
                ...request.filters,
                cursor,
            },
            controller.signal
        ).then((result) => {
            if (!controller.signal.aborted) {
                setResponse({
                    request,
                    data: result,
                    error: "",
                });
            }
        }).catch((error: unknown) => {
            if (!controller.signal.aborted) {
                setResponse({
                    request,
                    data: null,
                    error: error instanceof Error
                        ? error.message
                        : "로그 조회에 실패했습니다.",
                });
            }
        });

        return () => {
            controller.abort();
        };

    }, [active, currentResponse, request]);

    /**
     * 검색 조건을 변경하면 커서와 선택된 로그를 초기화합니다.
     * 서버에서 반환한 커서는 새 검색 조건에 재사용하지 않습니다.
     */
    function search(filters: LogListInput): void {
        setDraft(filters);
        setSelectedId(null);

        setRequest({
            filters: {
                ...filters,
                requestId: filters.requestId?.trim(),
                keyword: filters.keyword?.trim(),
            },
            cursors: [null],
        });
    }

    /** 검색 조건을 초기값으로 되돌리고 최신 목록을 조회합니다. */
    function reset(): void {
        search(
            createDefaultLogFilters()
        );
    }

    /** 입력 중인 검색어가 아닌 마지막 적용된 조건으로 다시 조회합니다. */
    function refresh(): void {
        setSelectedId(null);

        setRequest({
            filters: request.filters,
            cursors: [null],
        });
    }

    /** 현재 요청을 재실행하여 일시적인 조회 오류를 복구합니다. */
    function retry(): void {
        setRequest({
            ...request,
        });
    }

    /** 이전 페이지의 커서로 돌아갑니다. */
    function previous(): void {
        if (loading || request.cursors.length <= 1) {
            return;
        }

        setSelectedId(null);

        setRequest({
            ...request,
            cursors: request.cursors.slice(0, -1),
        });
    }

    /** 서버가 다음 페이지를 확인한 경우에만 이동합니다. */
    function next(): void {
        if (
            loading ||
            !data?.hasMore ||
            !data.nextCursor ||
            request.cursors.includes(data.nextCursor)
        ) {
            return;
        }

        setSelectedId(null);

        setRequest({
            ...request,
            cursors: [
                ...request.cursors,
                data.nextCursor,
            ],
        });
    }

    const selected = data?.items.find(
        item => item.id === selectedId
    ) ?? data?.items[0] ?? null;

    return {
        draft,
        setDraft,
        data,
        selected,
        setSelectedId,
        loading,
        error: currentResponse?.error ?? "",
        page: request.cursors.length,
        canPrevious: request.cursors.length > 1 && !loading,
        canNext: Boolean(
            !loading &&
            data?.hasMore &&
            data.nextCursor &&
            !request.cursors.includes(data.nextCursor)
        ),
        search,
        reset,
        refresh,
        retry,
        previous,
        next,
    };
}
