import { format } from "winston";
import type { LogCategory } from "./types";

/** 파일 분류에 따라 로그가 하나의 파일에만 기록되도록 필터링합니다. */
export function categoryFilter(category: LogCategory) {
    return format((info) => info.category === category ? info : false)();
}

/**
 * 개발 환경에서 사람이 읽기 쉬운 문자열을 출력합니다.
 * ANSI 색상은 콘솔에만 적용하고 파일에는 기록하지 않습니다.
 */
export function readableFormat(color = false) {
    const print = format.printf((info) => {
        const { timestamp, level, message, category, sql, sqlTemplate, parameters, ...metadata } = info;

        const detail = Object.keys(metadata).length > 0
            ? ` ${JSON.stringify(metadata)}`
            : "";

        // 템플릿은 파일에 보관하며 콘솔에는 바인딩된 SQL과 인자만 표시합니다.
        void sqlTemplate;

        const query = typeof sql === "string"
            ? `\n${sql}\nParameters: ${Array.isArray(parameters) ? JSON.stringify(parameters) : String(parameters)}`
            : "";

        return `${timestamp} [${color ? String(level) : String(level).toUpperCase()}] [${category}] ${message}${detail}${query}`;
    });

    return color ? format.combine(format.colorize(), print) : print;
}
