import { format } from "sql-formatter";
import { getLoggingConfig } from "./config";
import { logger } from "./logger";
import { getRequestContext } from "./request-context";
import { bindSqlForDisplay } from "./sql-parameters";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/;

/**
 * 운영 환경에서는 명시적으로 활성화한 경우에만 SQL 이벤트를 구독합니다.
 * 설정 변경 시 서버 재시작이 필요합니다.
 */
export function isSqlLoggingEnabled(): boolean {
    const flag = process.env.ERP_LOG_SQL_ENABLED;

    if (flag === "true") return true;
    if (flag === "false") return false;

    return !getLoggingConfig().production;
}

/**
 * SQL commenter에는 인증 정보나 실제 인자를 넣지 않습니다.
 * 단일 모델 요청만 요청 ID로 연결하며, Prisma가 묶어서 실행한 쿼리는
 * 여러 요청에 걸칠 가능성이 있으므로 특정 요청 ID를 붙이지 않습니다.
 * Raw SQL은 별도의 안전성 확인 전까지 주석과 원문 출력을 제외합니다.
 */
export function createSqlComment(context: {
    query: { type: string; modelName?: string; action: string };
}): Record<string, string | undefined> {
    const { query } = context;

    if (!query.modelName || !IDENTIFIER.test(query.modelName) ||
        !IDENTIFIER.test(query.action)) {
        return {};
    }

    const requestId = query.type === "single"
        ? getRequestContext()?.requestId
        : undefined;

    return {
        erp_action: query.action,
        erp_model: query.modelName,
        erp_request_id: requestId && UUID.test(requestId) ? requestId : undefined,
    };
}

/**
 * Prisma가 붙이는 고정 형식의 주석만 분리합니다.
 * 주석에서 요청 ID를 확인하지 못하면 임의의 비동기 문맥을 사용하지 않습니다.
 */
export function parseSqlEvent(query: string, params?: string): {
    sql?: string;
    sqlTemplate?: string;
    parameters?: (number | boolean | string)[];
    model?: string;
    action?: string;
    requestId?: string;
} {
    const result = query.match(/\s*\/\*erp_action='([a-zA-Z_][a-zA-Z0-9_]{0,99})',erp_model='([a-zA-Z_][a-zA-Z0-9_]{0,99})'(?:,erp_request_id='([0-9a-f-]{36})')?\*\/\s*$/i);

    if (!result) {
        return {};
    }

    const [, action, model, id] = result;
    const requestId = id && UUID.test(id) ? id : undefined;
    // 토큰으로 치환되지 않은 문자열이나 추가 주석이 있는 SQL은 원문을 숨깁니다.
    const candidate = query.slice(0, result.index).trim();
    const safe = candidate.length <= 20000 &&
        !/['"\\#]|\/\*|\*\/|--|\x00/.test(candidate);

    if (!safe) {
        return { action, model, requestId };
    }

    try {
        const options = { language: "mysql" as const, keywordCase: "upper" as const, tabWidth: 4 };
        const sqlTemplate = format(candidate, options);
        const bound = bindSqlForDisplay(candidate, params);

        return {
            action,
            model,
            requestId,
            sql: bound ? format(bound.sql, options) : sqlTemplate,
            sqlTemplate,
            parameters: bound?.parameters,
        };
    } catch {
        // 정렬 실패가 DB 조회나 업무 처리 실패로 이어지지 않도록 합니다.
        return { action, model, requestId };
    }
}

/**
 * SQL 이벤트의 인자는 허용 정책에 따라 조회용 SQL로 변환합니다.
 * 실제 인자는 별도로 저장하지 않으며, 허용되지 않은 값은 마스킹합니다.
 * SQL 원문이 안전한 모델 쿼리인지 확인하지 못하면 실행 시간만 남깁니다.
 * Prisma 이벤트가 제공하는 실행 시간은 ORM 전체 처리 시간과 구분됩니다.
 */
export function logPrismaQuery(event: { query: string; duration: number; params?: string }): void {
    try {
        const detail = parseSqlEvent(event.query, event.params);
        const context = getRequestContext();

        logger.sql(
            "Prisma SQL 실행",
            {
                module: "PRISMA",
                operation: detail.action,
                model: detail.model,
                requestId: detail.requestId,
                userId: detail.requestId && context?.requestId === detail.requestId
                    ? context.userId
                    : undefined,
                durationMs: Math.round(event.duration * 100) / 100,
            },
            detail.sql,
            detail.sqlTemplate,
            detail.parameters
        );
    } catch {
        // Prisma 이벤트 콜백에서 발생한 로깅 오류는 DB 호출에 전파하지 않습니다.
    }
}
