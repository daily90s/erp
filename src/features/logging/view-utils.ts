import type {
    StatusTone,
} from "@/components/common/StatusBadge";

import type {
    LogCategory,
    LogLevel,
    LogProcess,
} from "./types";

/** 로그 분류 및 프로세스의 화면 표시명 */
export const LOG_CATEGORY_LABELS: Record<LogCategory, string> = {
    application: "Application",
    access: "Access",
    error: "Error",
    sql: "SQL",
};

export const LOG_PROCESS_LABELS: Record<LogProcess, string> = {
    web: "웹 서버",
    worker: "알림 워커",
};

/**
 * 로그 레벨을 기존 공통 상태 배지에 연결합니다.
 *
 * FATAL만 공통 오류 배지보다 강하게 표시하고
 * 그 외 색상은 기존 상태 디자인을 재사용합니다.
 */
export const LOG_LEVEL_TONES: Record<LogLevel, StatusTone> = {
    debug: "neutral",
    info: "info",
    warn: "warning",
    error: "danger",
    fatal: "danger",
};

/**
 * UTC 로그를 한국 시간으로 표시합니다.
 *
 * DB 및 API의 UTC 값은 변경하지 않으며,
 * 조회 화면에서만 KST 날짜와 밀리초 단위의 시간을 표시합니다.
 */
export function formatLogTimestamp(
    timestamp: string
): string {
    const millis = Date.parse(timestamp);

    if (!Number.isFinite(millis)) {
        return "-";
    }

    return new Date(millis + 9 * 60 * 60 * 1000)
        .toISOString()
        .replace("T", " ")
        .slice(0, -1);
}

/** 검색 기준일을 브라우저의 임의 시간대 대신 한국 시간으로 초기화합니다. */
export function getTodayKoreanDate(): string {
    return formatLogTimestamp(
        new Date().toISOString()
    ).slice(0, 10);
}

/**
 * SQL 구문 표시용 토큰
 *
 * 구문 강조만 수행하며 SQL 자체를 실행하거나 수정하지 않습니다.
 */
export interface SqlDisplayToken {
    text: string;
    kind: "keyword" | "string" | "identifier" | "number" | "plain";
}

const SQL_KEYWORDS = new Set([
    "SELECT", "FROM", "WHERE", "JOIN", "LEFT", "RIGHT",
    "INNER", "OUTER", "ON", "AS", "AND", "OR", "NOT",
    "IN", "IS", "NULL", "TRUE", "FALSE", "ORDER", "BY",
    "GROUP", "HAVING", "ASC", "DESC", "LIMIT", "OFFSET",
    "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE",
    "DISTINCT", "COUNT", "SUM", "MAX", "MIN", "AVG",
    "CASE", "WHEN", "THEN", "ELSE", "END", "WITH",
    "UNION", "ALL", "FOR", "EXISTS", "LIKE", "BETWEEN",
]);

/**
 * SQL 구문을 안전한 React 텍스트 요소로 분리합니다.
 *
 * HTML 문자열 생성 및 dangerouslySetInnerHTML은 사용하지 않습니다.
 * 인용된 문자열 속 키워드는 별도 강조하지 않습니다.
 */
export function tokenizeSqlDisplay(
    sql: string
): SqlDisplayToken[] {
    const parts = sql.split(
        /('(?:''|[^'])*'|`[^`]*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g
    );

    return parts
        .filter(Boolean)
        .map((text): SqlDisplayToken => {
            if (text.startsWith("'")) {
                return { text, kind: "string" };
            }

            if (text.startsWith("`")) {
                return { text, kind: "identifier" };
            }

            if (/^\d+(?:\.\d+)?$/.test(text)) {
                return { text, kind: "number" };
            }

            if (SQL_KEYWORDS.has(text.toUpperCase())) {
                return { text, kind: "keyword" };
            }

            return { text, kind: "plain" };
        });
}
