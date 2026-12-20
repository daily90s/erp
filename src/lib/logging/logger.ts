import { addColors, createLogger, format, transports, type Logger } from "winston";
import { getLoggingConfig } from "./config";
import { getRequestContext } from "./request-context";
import { readableFormat } from "./format";
import { sanitizeError, sanitizeMetadata } from "./sanitizer";
import { createLoggingTransports, reportLoggingFailure } from "./transports";
import type { LogCategory, LogLevel, LogMetadata } from "./types";

/**
 * 서버 전용 Logger입니다.
 *
 * Next.js 개발 서버 Hot Reload 시 파일 transport가 중복 생성되지 않도록
 * 프로세스 전역에 인스턴스를 보존합니다.
 * 브라우저 컴포넌트에서는 이 모듈을 import하지 않습니다.
 */
const globalForLogger = globalThis as typeof globalThis & {
    erpLogger?: Logger;
};

/** 시스템 운영 불가 수준의 FATAL을 ERROR보다 높은 심각도로 분류합니다. */
const levels = { fatal: 0, error: 1, warn: 2, info: 3, debug: 4 };
addColors({ fatal: "red", error: "red", warn: "yellow", info: "green", debug: "blue" });

function initializeLogger(): Logger {
    const config = getLoggingConfig();

    try {
        const logger = createLogger({
            levels,
            level: config.level,
            format: format.timestamp(),
            transports: createLoggingTransports(config),
            exitOnError: false,
        });

        logger.on("error", reportLoggingFailure);

        return logger;
    } catch {
        // 파일 생성 실패로 서버의 업무 기능을 중단하지 않습니다.
        reportLoggingFailure();

        const logger = createLogger({
            levels,
            level: config.level,
            format: format.combine(
                format.timestamp(),
                config.production ? format.json() : readableFormat()
            ),
            transports: [new transports.Console()],
            exitOnError: false,
        });

        logger.on("error", reportLoggingFailure);

        return logger;
    }
}

function getLogger(): Logger {
    globalForLogger.erpLogger ??= initializeLogger();

    return globalForLogger.erpLogger;
}

/** 요청 문맥 안에서는 인증 전 userId도 명시적으로 제외합니다. */
function requestMetadata(): LogMetadata {
    const context = getRequestContext();

    return context ? { ...context, userId: context.userId } : {};
}

/**
 * 안전한 로그 기록 진입점입니다.
 * message에는 코드에서 정의한 고정 메시지만 전달합니다.
 * 오류 인자는 원본 메시지를 배제하고 허용된 메타데이터만 기록합니다.
 */
function write(
    level: LogLevel,
    message: string,
    metadata: LogMetadata = {},
    category: LogCategory = "application",
    error?: unknown,
    sql?: string,
    useRequestContext = true,
    sqlTemplate?: string,
    parameters?: (number | boolean | string)[]
): void {
    try {
        const logger = getLogger();

        if (logger.writableEnded || !logger.isLevelEnabled(level)) {
            return;
        }

        logger.log({
            level,
            message: message.replace(/[\r\n\u001b]/g, " ").slice(0, 500),
            category: level === "error" || level === "fatal" ? "error" : category,
            // 인증된 요청 문맥을 우선 사용하여 대상 사용자 ID가 덮어쓰지 않도록 합니다.
            ...sanitizeMetadata({ ...metadata, ...(useRequestContext ? requestMetadata() : {}) }),
            ...(category === "sql" ? {
                sql: sql ?? "[SQL 원문 생략]",
                sqlTemplate,
                parameters: parameters ?? "[기록 제외]",
            } : {}),
            ...(error !== undefined ? sanitizeError(error) : {}),
        });
    } catch {
        reportLoggingFailure();
    }
}

/** 업무 및 인프라 모듈에서 사용할 공통 로깅 API입니다. */
export const logger = {
    /** DEBUG가 비활성화된 경우 서비스 추적 비용을 생략합니다. */
    isDebugEnabled: (): boolean => {
        try {
            return getLogger().isLevelEnabled("debug");
        } catch {
            reportLoggingFailure();
            return false;
        }
    },

    debug: (message: string, metadata?: LogMetadata) =>
        write("debug", message, metadata),

    info: (message: string, metadata?: LogMetadata) =>
        write("info", message, metadata),

    warn: (message: string, metadata?: LogMetadata) =>
        write("warn", message, metadata),

    /** 복구 가능한 장애는 원문을 제외한 오류 정보와 함께 WARN으로 남깁니다. */
    warnError: (message: string, error: unknown, metadata?: LogMetadata) =>
        write("warn", message, metadata, "application", error),

    /** 접근 기록은 업무 오류와 구분하여 응답 상태와 관계없이 access 파일에 기록합니다. */
    access: (message: string, metadata?: LogMetadata) =>
        write("info", message, metadata, "access"),

    /**
     * Prisma SQL 이벤트 전용 진입점입니다.
     * sql은 SQL 로깅 모듈에서 검증 및 정렬한 문자열만 전달합니다.
     * 이벤트 콜백의 비동기 문맥을 자동으로 합성하지 않습니다.
     */
    sql: (
        message: string,
        metadata: LogMetadata,
        sql?: string,
        sqlTemplate?: string,
        parameters?: (number | boolean | string)[]
    ) => write("info", message, metadata, "sql", undefined, sql, false, sqlTemplate, parameters),

    fatal: (message: string, error: unknown, metadata?: LogMetadata) =>
        write("fatal", message, metadata, "error", error),

    error: (message: string, error: unknown, metadata?: LogMetadata) =>
        write("error", message, metadata, "error", error),
};

/**
 * 독립 워커 종료 전에 Winston의 대기 로그를 전송합니다.
 * 파일 장애로 프로세스가 무기한 종료되지 않는 상황을 방지합니다.
 * OS 디스크 동기화까지 보장하는 기능은 아닙니다.
 */
export async function flushLogging(): Promise<void> {
    const instance = globalForLogger.erpLogger;

    if (!instance || instance.writableFinished) {
        return;
    }

    await new Promise<void>((resolve) => {
        const finish = () => {
            clearTimeout(timer);
            instance.removeListener("finish", finish);
            resolve();
        };
        const timer = setTimeout(finish, 2000);

        instance.once("finish", finish);

        try {
            instance.end();
        } catch {
            finish();
        }
    });
}
