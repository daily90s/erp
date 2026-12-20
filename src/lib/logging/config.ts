import path from "node:path";
import type { LogCategory, LogLevel } from "./types";

/**
 * 보관 일수를 검증합니다. 잘못된 값으로 무기한 보관되는 것을 막습니다.
 */
function readDays(value: string | undefined, fallback: number): number {
    if (!value || !/^\d+$/.test(value)) {
        return fallback;
    }

    const days = Number(value);

    return Number.isSafeInteger(days) && days >= 1 && days <= 3650
        ? days
        : fallback;
}

/** 파일 최대 크기(MB)를 검증합니다. */
function readMaxSize(value: string | undefined): string {
    if (!value || !/^\d+$/.test(value)) {
        return "10m";
    }

    const size = Number(value);

    return Number.isSafeInteger(size) && size >= 1 && size <= 1024
        ? `${size}m`
        : "10m";
}

/** 실행 환경별 기본 로그 레벨과 명시적인 설정값을 결정합니다. */
function readLevel(production: boolean): LogLevel {
    const level = process.env.ERP_LOG_LEVEL;

    if (level === "debug" || level === "info" ||
        level === "warn" || level === "error" || level === "fatal") {
        return level;
    }

    return production ? "info" : "debug";
}

/**
 * 공통 로그 설정입니다.
 *
 * 날짜 경계와 기록 시각은 모두 UTC로 관리합니다.
 * 웹 서버와 별도 워커는 ERP_LOG_PROCESS 값으로 출력 경로를 분리합니다.
 */
export function getLoggingConfig() {
    const production = process.env.NODE_ENV === "production";
    const processName = process.env.ERP_LOG_PROCESS || "web";
    const safeProcessName = /^[a-zA-Z0-9_-]{1,40}$/.test(processName)
        ? processName
        : "web";

    const retention: Record<LogCategory, number> = {
        application: readDays(process.env.ERP_LOG_RETENTION_DAYS, 30),
        access: readDays(process.env.ERP_LOG_ACCESS_RETENTION_DAYS, 30),
        error: readDays(process.env.ERP_LOG_ERROR_RETENTION_DAYS, 90),
        sql: readDays(process.env.ERP_LOG_SQL_RETENTION_DAYS, 7),
    };

    return {
        production,
        level: readLevel(production),
        directory: path.resolve(
            process.env.ERP_LOG_DIR || "logs",
            safeProcessName
        ),
        maxSize: readMaxSize(process.env.ERP_LOG_MAX_SIZE_MB),
        retention,
    };
}
