import path from "node:path";
import { format, transports } from "winston";
import DailyRotateFile from "winston-daily-rotate-file";
import { getLoggingConfig } from "./config";
import { categoryFilter, readableFormat } from "./format";
import type { LogCategory } from "./types";

/**
 * 로그 저장 실패는 업무 오류로 전파하지 않습니다.
 * 로거 내부 장애를 같은 로거로 기록하면 무한 재귀가 발생할 수 있으므로
 * 표준 오류 출력으로 한 번만 알려 줍니다.
 */
let reported = false;

export function reportLoggingFailure(): void {
    if (reported) {
        return;
    }

    reported = true;

    try {
        process.stderr.write("[ERP Logging] 로그 출력 또는 파일 저장 실패\n");
    } catch {
        // 표준 오류 스트림까지 사용할 수 없는 경우 업무 처리는 계속합니다.
    }
}

/**
 * 날짜 또는 크기에 따라 파일을 순환하며 이전 파일은 gzip 압축합니다.
 * 각 분류에는 독립적인 보관 상태 파일을 사용합니다.
 */
export function createLoggingTransports(config: ReturnType<typeof getLoggingConfig>) {
    const consoleTransport = new transports.Console({
        format: config.production ? format.json() : readableFormat(Boolean(process.stdout.isTTY)),
    });

    consoleTransport.on("error", reportLoggingFailure);

    const categories: LogCategory[] = ["application", "access", "error", "sql"];

    const fileTransports = categories.map((category) => {
        const directory = path.join(config.directory, category);

        const transport = new DailyRotateFile({
            dirname: directory,
            // 기존 텍스트 .log와 섞이지 않도록 JSON Lines 전용 파일을 생성합니다.
            filename: `${category}-%DATE%.jsonl`,
            datePattern: "YYYY-MM-DD",
            utc: true,
            zippedArchive: true,
            options: { flags: "a", mode: 0o600 },
            maxSize: config.maxSize,
            maxFiles: `${config.retention[category]}d`,
            auditFile: path.join(directory, ".rotation-state.json"),
            format: format.combine(
                categoryFilter(category),
                format.json()
            ),
        });

        transport.on("error", reportLoggingFailure);

        return transport;
    });

    return [consoleTransport, ...fileTransports];
}
