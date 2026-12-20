import {
    createHash,
} from "node:crypto";

import path from "node:path";

import {
    sanitizeMetadata,
} from "../../lib/logging/sanitizer";

import {
    bindSqlForDisplay,
} from "../../lib/logging/sql-parameters";

import {
    withServiceLogging,
} from "../../lib/logging/service-logger";

import {
    findLogFiles,
    readLogFile,
    type LogFile,
    type ScanBudget,
} from "./file-reader";

import {
    LOG_LEVELS,
    LOG_VIEWER_LIMITS,
} from "./policy";

import {
    encodeLogCursor,
    getLogDateRange,
    LogViewerError,
} from "./validation";

import type {
    LogCursor,
    LogItem,
    LogList,
    LogQuery,
} from "./types";

/**
 * 내부 조회 후보
 *
 * SQL 상세 및 스택 변환 비용을 줄이기 위해
 * 최종 화면에 반환할 기록에 대해서만 상세 필드를 구성합니다.
 */
interface LogCandidate {
    item: LogItem;
    raw: Record<string, unknown>;
}

/** 개발 서버 모듈 갱신 시에도 공용 조회 실행 제한 유지 */
const globalForLogViewer = globalThis as typeof globalThis & {
    erpLogViewerReads?: number;
};

/**
 * 화면 조회용 기록 순서
 *
 * 기록 시각이 같을 경우에도 커서의 순서를 일정하게 유지합니다.
 */
function compareCursor(
    a: LogCursor,
    b: LogCursor
): number {
    return (
        b.timestamp.localeCompare(a.timestamp) ||
        b.id.localeCompare(a.id)
    );
}

/**
 * 개별 JSON Lines 기록 검증 및 기본 필드 변환
 *
 * 로그 파일명과 줄 위치에서 식별값을 생성하므로
 * 파일 경로 및 실제 서버 디렉터리를 응답에 포함하지 않습니다.
 */
function parseLogLine(
    line: Buffer,
    file: LogFile,
    position: number
): LogCandidate | null {
    try {
        const raw: unknown = JSON.parse(
            line.toString("utf8")
        );

        if (
            !raw ||
            typeof raw !== "object" ||
            Array.isArray(raw)
        ) {
            return null;
        }

        const record = raw as Record<string, unknown>;

        const level = LOG_LEVELS.find(
            value => value === record.level
        );

        if (
            !level ||
            record.category !== file.category ||
            typeof record.message !== "string" ||
            typeof record.timestamp !== "string" ||
            !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.timestamp) ||
            new Date(record.timestamp).toISOString() !== record.timestamp
        ) {
            return null;
        }

        const metadata = sanitizeMetadata(record);

        const id = createHash("sha256")
            .update(file.key)
            .update(":")
            .update(String(position))
            .digest("hex")
            .slice(0, 32);

        return {
            raw: record,
            item: {
                ...metadata,
                id,
                timestamp: record.timestamp,
                process: file.process,
                category: file.category,
                level,
                message: record.message
                    .replace(/[\u0000-\u001f\u007f]/g, " ")
                    .slice(0, 500),
            },
        };
    } catch {
        return null;
    }
}

/**
 * 요청 ID 및 화면 검색 조건 적용
 *
 * 검색어는 정규식이 아닌 일반 문자열로 비교합니다.
 * 요청 본문, SQL 인자, 비밀번호 등의 원문 검색은 지원하지 않습니다.
 */
function matchesQuery(
    item: LogItem,
    query: LogQuery,
    range: ReturnType<typeof getLogDateRange>
): boolean {
    if (
        item.timestamp < range.start ||
        item.timestamp >= range.end ||
        (
            query.level !== "all" &&
            item.level !== query.level
        ) ||
        (
            query.requestId &&
            item.requestId?.toLowerCase() !== query.requestId
        ) ||
        (
            query.cursor &&
            compareCursor(item, query.cursor) <= 0
        )
    ) {
        return false;
    }

    if (!query.keyword) {
        return true;
    }

    const keyword = query.keyword.toLowerCase();

    return [
        item.message,
        item.module,
        item.operation,
        item.route,
        item.model,
    ].some(value =>
        value?.toLowerCase().includes(keyword)
    );
}

/**
 * 최종 반환 기록의 상세 정보 구성
 *
 * 기존 공통 로거의 메타데이터 및 SQL 마스킹 정책을 재사용합니다.
 * 원본 오류 메시지와 임의 SQL 원문은 반환하지 않습니다.
 */
function toLogItem(candidate: LogCandidate): LogItem {
    const { item, raw } = candidate;

    if (
        typeof raw.errorType === "string" &&
        /^[a-zA-Z][a-zA-Z0-9_]{0,60}$/.test(raw.errorType)
    ) {
        item.errorType = raw.errorType;
    }

    if (Array.isArray(raw.stackFrames)) {
        item.stackFrames = raw.stackFrames
            .filter(
                (frame): frame is string =>
                    typeof frame === "string" &&
                    /^at\s/.test(frame)
            )
            .slice(0, 12)
            .map(frame =>
                frame
                    .replace(/[\u0000-\u001f\u007f]/g, " ")
                    .replace(/(?:file|https?):\/\/[^\s)]+/gi, "[location]")
                    .slice(0, 500)
            );
    }

    if (
        item.category !== "sql" ||
        typeof raw.sqlTemplate !== "string" ||
        raw.sqlTemplate.length > 20_000 ||
        /['"\\#]|\/\*|\*\/|--|\x00/.test(raw.sqlTemplate)
    ) {
        return item;
    }

    item.sqlTemplate = raw.sqlTemplate;

    // 파일에 저장된 표시용 SQL 대신 템플릿과 안전한 인자로 다시 구성합니다.
    if (
        Array.isArray(raw.parameters) &&
        raw.parameters.length <= 2_000
    ) {
        const bound = bindSqlForDisplay(
            raw.sqlTemplate,
            JSON.stringify(raw.parameters)
        );

        if (bound) {
            item.sql = bound.sql;
            item.parameters = bound.parameters;
        }
    }

    item.sql ??= item.sqlTemplate;

    return item;
}

/**
 * 정렬된 최신 후보 목록 유지
 *
 * 전체 기록을 메모리에 적재하거나 정렬하지 않고
 * 페이지 크기와 다음 페이지 확인용 한 건만 유지합니다.
 */
function addCandidate(
    candidates: LogCandidate[],
    candidate: LogCandidate,
    limit: number
): void {
    let left = 0;
    let right = candidates.length;

    while (left < right) {
        const middle = Math.floor(
            (left + right) / 2
        );

        if (compareCursor(candidate.item, candidates[middle].item) < 0) {
            right = middle;
        } else {
            left = middle + 1;
        }
    }

    if (left >= limit) {
        return;
    }

    candidates.splice(
        left,
        0,
        candidate
    );

    if (candidates.length > limit) {
        candidates.pop();
    }
}

/**
 * 단일 한국 날짜 범위의 시스템 로그 조회
 *
 * JSONL 원본 및 gzip 보관 파일을 지원합니다.
 * 일반 파일은 최신 줄부터 확인하며 읽기 도중 추가되는
 * 미완성 줄은 다음 조회에서 확인할 수 있도록 제외합니다.
 *
 * root는 API 요청값이 아니라 서버 설정 또는 테스트에서만 전달합니다.
 */
export async function readSystemLogs(
    query: LogQuery,
    root: string = path.resolve(
        process.env.ERP_LOG_DIR || "logs"
    )
): Promise<LogList> {
    const range = getLogDateRange(query.date);

    const budget: ScanBudget = {
        remainingBytes: LOG_VIEWER_LIMITS.MAX_SCAN_BYTES,
        remainingLines: LOG_VIEWER_LIMITS.MAX_LINES,
        deadline: Date.now() + LOG_VIEWER_LIMITS.MAX_DURATION_MS,
        partial: false,
        scannedFiles: 0,
    };

    const candidates: LogCandidate[] = [];

    const files = await findLogFiles(
        root,
        query,
        budget
    );

    for (const file of files) {
        if (
            budget.remainingBytes <= 0 ||
            budget.remainingLines <= 0 ||
            Date.now() >= budget.deadline
        ) {
            budget.partial = true;

            break;
        }

        const content = await readLogFile(
            file,
            budget
        );

        if (!content) {
            continue;
        }

        const { buffer, offset } = content;

        // 현재 기록 중인 마지막 줄은 개행 문자가 있는 경우에만 조회합니다.
        let end = buffer.lastIndexOf(10);

        if (end < buffer.length - 1) {
            budget.partial = true;
        }

        while (end >= 0) {
            if (
                budget.remainingLines <= 0 ||
                Date.now() >= budget.deadline
            ) {
                budget.partial = true;

                break;
            }

            const previous = end === 0
                ? -1
                : buffer.lastIndexOf(10, end - 1);

            const start = previous + 1;

            // 파일 일부만 읽은 경우 시작 위치의 잘린 줄을 제외합니다.
            if (previous < 0 && offset > 0) {
                break;
            }

            budget.remainingLines--;

            if (end - start > LOG_VIEWER_LIMITS.MAX_LINE_BYTES) {
                budget.partial = true;
            } else if (end > start) {
                const candidate = parseLogLine(
                    buffer.subarray(start, end),
                    file,
                    offset + start
                );

                if (!candidate) {
                    budget.partial = true;
                } else if (matchesQuery(candidate.item, query, range)) {
                    addCandidate(
                        candidates,
                        candidate,
                        query.limit + 1
                    );
                }
            }

            end = previous;
        }
    }

    const hasMore = candidates.length > query.limit;

    const items = candidates
        .slice(0, query.limit)
        .map(toLogItem);

    const last = items[items.length - 1];

    return {
        items,
        hasMore,
        nextCursor: hasMore && last
            ? encodeLogCursor(last)
            : null,
        partial: budget.partial,
        scannedFiles: budget.scannedFiles,
    };
}

/**
 * 시스템 로그 조회 서비스
 *
 * 동시에 많은 관리자 조회가 발생해도
 * 파일 I/O 및 압축 해제가 업무 서버의 자원을 과도하게 사용하지 않도록 제한합니다.
 */
async function getSystemLogs(
    query: LogQuery
): Promise<LogList> {
    const running = globalForLogViewer.erpLogViewerReads ?? 0;

    if (running >= LOG_VIEWER_LIMITS.MAX_CONCURRENT_READS) {
        throw new LogViewerError(
            429,
            "로그 조회가 진행 중입니다. 잠시 후 다시 시도해 주세요."
        );
    }

    globalForLogViewer.erpLogViewerReads = running + 1;

    try {
        return await readSystemLogs(query);
    } finally {
        globalForLogViewer.erpLogViewerReads = Math.max(
            0,
            (globalForLogViewer.erpLogViewerReads ?? 1) - 1
        );
    }
}

/** 기존 공통 서비스 로거를 사용하여 조회 실행 시간을 기록합니다. */
const tracedGetSystemLogs = withServiceLogging(
    "LOGGING",
    "getSystemLogs",
    getSystemLogs
);

export {
    tracedGetSystemLogs as getSystemLogs,
};
