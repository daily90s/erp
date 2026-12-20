import { logger } from "./logger";
import { runWithoutRequestContext } from "./request-context";
import type { LogMetadata } from "./types";

/** 인프라의 동일 장애 메시지는 30초에 한 번만 기록합니다. */
const REPEAT_INTERVAL_MS = 30_000;
const lastRecorded = new Map<string, number>();

/**
 * Redis 연결 및 프로세스 공용 이벤트 상태를 기록합니다.
 *
 * 식별자는 소스에서 선언한 고정 값이며 사용자별 데이터는 사용하지 않습니다.
 * 기존 재연결 횟수, 업무 재시도, 이벤트 전달 정책은 변경하지 않습니다.
 */
export function logInfrastructure(
    key: string,
    level: "info" | "warn" | "error",
    message: string,
    metadata: LogMetadata,
    error?: unknown
): void {
    if (level !== "info") {
        const now = Date.now();
        const previous = lastRecorded.get(key);

        if (previous !== undefined && now - previous < REPEAT_INTERVAL_MS) {
            return;
        }

        lastRecorded.set(key, now);
    }

    runWithoutRequestContext(() => {
        if (level === "error") {
            logger.error(message, error, metadata);
        } else if (level === "warn" && error !== undefined) {
            logger.warnError(message, error, metadata);
        } else {
            logger[level](message, metadata);
        }
    });
}
