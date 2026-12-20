import {
    LOG_CATEGORIES,
    LOG_LEVELS,
    LOG_PROCESSES,
    LOG_VIEWER_LIMITS,
} from "./policy";

import type {
    LogCursor,
    LogQuery,
} from "./types";

/**
 * 로그 조회 요청 및 실행 제한에 사용하는 공통 오류
 */
export class LogViewerError extends Error {
    constructor(
        public readonly status: number,
        message: string
    ) {
        super(message);

        this.name = "LogViewerError";
    }
}

/** 서버 날짜와 무관하게 한국 기준 날짜를 반환합니다. */
export function getKoreanDate(
    now: Date = new Date()
): string {
    return new Date(
        now.getTime() + 9 * 60 * 60 * 1000
    ).toISOString().slice(0, 10);
}

/**
 * 한국 기준 하루의 범위를 UTC 절대 시각으로 변환합니다.
 *
 * UTC 파일명 날짜가 두 개의 날짜에 걸치는 경우도 처리하며
 * 종료 시각은 포함하지 않습니다.
 */
export function getLogDateRange(date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new LogViewerError(400, "조회 날짜가 올바르지 않습니다.");
    }

    const start = new Date(
        date + "T00:00:00+09:00"
    );

    if (
        !Number.isFinite(start.getTime()) ||
        getKoreanDate(start) !== date
    ) {
        throw new LogViewerError(400, "조회 날짜가 올바르지 않습니다.");
    }

    const end = new Date(
        start.getTime() + 24 * 60 * 60 * 1000
    );

    return {
        start: start.toISOString(),
        end: end.toISOString(),
        utcDates: [
            start.toISOString().slice(0, 10),
            new Date(end.getTime() - 1).toISOString().slice(0, 10),
        ],
    };
}

/** 고정된 선택 목록 외의 입력값을 거부합니다. */
function validateSelection<T extends string>(
    value: string | null,
    options: readonly T[],
    fallback: T | "all"
): T | "all" {
    if (value === null) {
        return fallback;
    }

    if (value === "all") {
        return value;
    }

    const selected = options.find(
        option => option === value
    );

    if (!selected) {
        throw new LogViewerError(400, "조회 조건이 올바르지 않습니다.");
    }

    return selected;
}

/**
 * 로그 페이지 이동 커서 검증
 *
 * 파일명 또는 경로를 커서에 저장하지 않습니다.
 * 임의 경로 접근 및 비정상적으로 긴 입력을 제한합니다.
 */
export function decodeLogCursor(value: string): LogCursor {
    try {
        if (!/^[a-zA-Z0-9_-]{1,200}$/.test(value)) {
            throw new Error();
        }

        const cursor: unknown = JSON.parse(
            Buffer.from(value, "base64url").toString("utf8")
        );

        if (
            typeof cursor !== "object" ||
            cursor === null ||
            !("timestamp" in cursor) ||
            !("id" in cursor) ||
            typeof cursor.timestamp !== "string" ||
            typeof cursor.id !== "string" ||
            !/^[a-f0-9]{32}$/.test(cursor.id) ||
            !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cursor.timestamp) ||
            new Date(cursor.timestamp).toISOString() !== cursor.timestamp
        ) {
            throw new Error();
        }

        return {
            timestamp: cursor.timestamp,
            id: cursor.id,
        };
    } catch {
        throw new LogViewerError(400, "로그 조회 위치가 올바르지 않습니다.");
    }
}

/** 검증된 기록의 시각과 식별값을 다음 페이지 커서로 변환합니다. */
export function encodeLogCursor(
    cursor: LogCursor
): string {
    return Buffer.from(
        JSON.stringify({
            timestamp: cursor.timestamp,
            id: cursor.id,
        }),
        "utf8"
    ).toString("base64url");
}

/**
 * API 요청 파라미터 검증
 *
 * 파일 경로 및 사용자 ID 등 조회 대상 파일을 변경할 수 있는
 * 임의 파라미터는 허용하지 않습니다.
 */
export function validateLogQuery(
    params: URLSearchParams
): LogQuery {
    const allowed = new Set([
        "date",
        "process",
        "category",
        "level",
        "requestId",
        "keyword",
        "limit",
        "cursor",
    ]);

    params.forEach((_value, key) => {
        if (
            !allowed.has(key) ||
            params.getAll(key).length !== 1
        ) {
            throw new LogViewerError(400, "지원하지 않는 조회 조건입니다.");
        }
    });

    const date = params.get("date") ?? getKoreanDate();

    getLogDateRange(date);

    const requestId = params.get("requestId")?.trim() || undefined;

    if (
        requestId &&
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)
    ) {
        throw new LogViewerError(400, "Request ID가 올바르지 않습니다.");
    }

    const keyword = params.get("keyword")?.trim() || undefined;

    if (
        keyword &&
        (
            keyword.length > LOG_VIEWER_LIMITS.MAX_KEYWORD_LENGTH ||
            /[\r\n\u0000-\u001f]/.test(keyword)
        )
    ) {
        throw new LogViewerError(400, "검색어가 올바르지 않습니다.");
    }

    const limitText = params.get("limit") ??
        String(LOG_VIEWER_LIMITS.DEFAULT_PAGE_SIZE);

    const limit = Number(limitText);

    if (
        !/^\d{1,2}$/.test(limitText) ||
        limit < 1 ||
        limit > LOG_VIEWER_LIMITS.MAX_PAGE_SIZE
    ) {
        throw new LogViewerError(400, "조회 건수가 올바르지 않습니다.");
    }

    const cursor = params.get("cursor");

    return {
        date,
        process: validateSelection(
            params.get("process"),
            LOG_PROCESSES,
            "all"
        ),
        category: validateSelection(
            params.get("category"),
            LOG_CATEGORIES,
            "all"
        ),
        level: validateSelection(
            params.get("level"),
            LOG_LEVELS,
            "all"
        ),
        requestId: requestId?.toLowerCase(),
        keyword,
        limit,
        cursor: cursor === null
            ? null
            : decodeLogCursor(cursor),
    };
}
