import type { LogMetadata } from "./types";

/**
 * 허용된 식별자만 기록합니다.
 * 요청 원문이나 임의 객체가 실수로 전달되어도 로그에 복사하지 않습니다.
 */
export function sanitizeMetadata(metadata: LogMetadata = {}): LogMetadata {
    const result: LogMetadata = {};

    for (const key of ["requestId", "module", "operation", "model"] as const) {
        const value = metadata[key];

        if (typeof value === "string" &&
            /^[a-zA-Z0-9_.:-]{1,100}$/.test(value)) {
            result[key] = value;
        }
    }

    // 고정 HTTP 메서드와 경로 패턴만 허용합니다. 쿼리 문자열 및 원본 URL은 제외합니다.
    if (typeof metadata.method === "string" &&
        /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(metadata.method)) {
        result.method = metadata.method;
    }

    if (typeof metadata.route === "string" &&
        /^\/api(?:\/[a-zA-Z0-9_[\].-]+)+$/.test(metadata.route) &&
        metadata.route.length <= 200) {
        result.route = metadata.route;
    }

    for (const key of [
        "userId", "status", "durationMs",
        "totalMenuCount", "activeMenuCount", "inactiveMenuCount",
        "totalPermissionCount", "activePermissionCount",
        "inactivePermissionCount",
        "notificationJobId", "scheduleId", "selected", "claimed",
        "sent", "cancelled", "skipped", "errors", "processed",
        "nextCursor", "pollIntervalMs",
    ] as const) {
        const value = metadata[key];

        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
            result[key] = value;
        }
    }

    return result;
}

/**
 * 외부 오류 메시지에는 SQL 인자, 비밀번호, 연결문자열 등이 포함될 수 있습니다.
 * 오류 객체 전체나 message/cause는 출력하지 않고 오류 유형과 스택 프레임만 남깁니다.
 *
 * 스택의 첫 줄(원본 오류 메시지)은 제외하며, 최대 12개 프레임으로 제한합니다.
 */
export function sanitizeError(error: unknown): {
    errorType: string;
    stackFrames?: string[];
} {
    if (!(error instanceof Error)) {
        return { errorType: "UnknownError" };
    }

    const errorType = /^[a-zA-Z][a-zA-Z0-9_]{0,60}$/.test(error.name)
        ? error.name
        : "Error";

    const stackFrames = error.stack
        ?.split("\n")
        .slice(1)
        .filter((line) => /^\s+at\s/.test(line))
        .slice(0, 12)
        .map((line) =>
            line.trim()
                .replace(/(?:file|https?):\/\/[^\s)]+/gi, "[location]")
                .slice(0, 500)
        );

    return { errorType, stackFrames };
}
