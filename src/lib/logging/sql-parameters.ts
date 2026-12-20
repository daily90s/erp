/**
 * SQL 로그에서 표시 가능한 인자의 범위를 관리합니다.
 *
 * 실제 SQL 실행에는 관여하지 않습니다.
 * 컬럼과 바인드 변수의 관계를 확실하게 확인할 수 있을 때만
 * 내부 식별자, 제한된 상태값, 업무 코드, 처리 일시 및
 * 페이지 조건 등을 표시합니다.
 */
const NUMERIC_COLUMNS = new Set([
    "user_id", "employee_id", "department_id", "role_id", "menu_id",
    "parent_menu_id", "permission_id", "schedule_id", "notification_id",
    "notification_job_id", "code_group_id", "code_id", "sort_order",
    "reminder_minutes", "repeat_interval", "repeat_count",
    "create_user", "update_user",
]);

const BOOLEAN_COLUMNS = new Set([
    "is_active", "is_allowed", "is_all_day", "is_system_mgr",
    "password_change_required",
]);

const FLAG_COLUMNS = new Set(["use_yn"]);

/**
 * 업무 식별 코드만 허용합니다.
 *
 * 로그인 ID, 인증번호, 인증 토큰, 사번, 이름, 주소 및
 * 자유 입력 데이터는 허용 목록에 추가하지 않습니다.
 * 업무 코드라도 허용된 문자 및 길이 조건을 충족해야 합니다.
 */
const BUSINESS_CODE_COLUMNS = new Set([
    "menu_code", "permission_code", "role_code", "department_code",
    "group_code", "code", "cache_code", "security_level",
    "schedule_type", "color_code", "override_color_code", "frequency",
    "end_type", "response_status", "exception_type", "notification_type",
    "source_type", "job_type", "job_status", "date_kind",
]);

/**
 * 업무 및 시스템 처리 시각의 표시 허용 목록입니다.
 *
 * 생년월일, 입사일, 인증 및 계정 잠금 관련 시각은 제외합니다.
 * DB 저장 시각을 변경하거나 KST로 다시 변환하지 않습니다.
 */
const DATETIME_COLUMNS = new Set([
    "create_dt", "update_dt", "start_dt", "end_dt",
    "original_start_dt", "override_start_dt", "override_end_dt",
    "scheduled_dt", "next_attempt_dt", "sent_dt", "read_dt",
    "response_dt",
]);

const DATE_COLUMNS = new Set([
    "holiday_date", "repeat_until",
]);

/**
 * 조회시 id 및 유지보수 측면에서 필요정보 마스킹 제거
 */
const TEXT_COLUMNS = new Set([
    "employee_number",
    "employee_name",
    "login_id",
    "department_name",
    "menu_name",
    "schedule_title",
    "description",
    // 표시할 문자열 컬럼 추가
]);

/** 지정된 형식 검증을 통과한 값만 표시용 SQL에 사용합니다. */
type SafeParameter = number | boolean | string;

interface SqlToken {
    text: string;
    start: number;
    end: number;
}

interface ParameterDisplay {
    sql: string;
    parameters: SafeParameter[];
}

const MASK: SafeParameter = "[MASKED]";

/**
 * 이미 검사된 모델 SQL만 토큰화합니다.
 * Prisma의 이스케이프된 일반 식별자, 연산자, 숫자 및 바인드 변수를 지원합니다.
 * 해석 불가능한 구문은 추측하지 않고 표시를 생략합니다.
 */
function tokenize(sql: string): SqlToken[] | undefined {
    const pattern = /\s+|`[a-zA-Z_][a-zA-Z0-9_$]*`|[a-zA-Z_][a-zA-Z0-9_]*|\d+(?:\.\d+)?|<=|>=|<>|!=|[?.,()=<>+*/%:;-]/gy;
    const tokens: SqlToken[] = [];

    while (pattern.lastIndex < sql.length) {
        const match = pattern.exec(sql);

        if (!match) {
            return undefined;
        }

        if (!/^\s+$/.test(match[0])) {
            tokens.push({
                text: match[0],
                start: match.index,
                end: pattern.lastIndex,
            });
        }
    }

    return tokens;
}

/** SQL 토큰에서 일반 컬럼명만 추출합니다. */
function columnName(token: SqlToken | undefined): string | undefined {
    if (!token || !/^(?:`[a-zA-Z_][a-zA-Z0-9_]*`|[a-zA-Z_][a-zA-Z0-9_]*)$/.test(token.text)) {
        return undefined;
    }

    return token.text.replace(/`/g, "").toLowerCase();
}

/**
 * 비교 조건, IN 목록 및 페이지 범위에 해당하는 파라미터의 컬럼을 찾습니다.
 * 함수 인자, 복합 표현식 등은 확인할 수 없으므로 반환하지 않습니다.
 */
function getPredicateColumn(tokens: SqlToken[], index: number): string | undefined {
    const previous = tokens[index - 1]?.text.toUpperCase();

    if (previous === "LIMIT" || previous === "OFFSET") {
        return "$pagination";
    }

    if (previous === "," && tokens[index - 2]?.text === "?" &&
        tokens[index - 3]?.text.toUpperCase() === "LIMIT") {
        return "$pagination";
    }

    if (previous && ["=", "!=", "<>", "<", ">", "<=", ">="].includes(previous)) {
        return columnName(tokens[index - 2]);
    }

    // 단순 IN (?, ?, ...) 패턴만 허용합니다.
    let cursor = index - 1;

    while (tokens[cursor]?.text === "," && tokens[cursor - 1]?.text === "?") {
        cursor -= 2;
    }

    if (tokens[cursor]?.text === "(" &&
        tokens[cursor - 1]?.text.toUpperCase() === "IN") {
        return columnName(tokens[cursor - 2]);
    }

    return undefined;
}

/**
 * INSERT INTO 테이블 (컬럼...) VALUES (?, ...) 구문을 정확히 검사합니다.
 * 단순 INSERT 또는 다중 행 INSERT만 지원하며 복잡한 표현식은 모두 마스킹합니다.
 */
function getInsertColumns(sql: string, parameterCount: number): string[] | undefined {
    const match = sql.match(/^INSERT\s+INTO\s+(?:`[a-zA-Z_][a-zA-Z0-9_]*`\s*\.\s*)?`[a-zA-Z_][a-zA-Z0-9_]*`\s*\(([^()]+)\)\s*VALUES\s+([\s\S]+?)\s*;?$/i);

    if (!match) {
        return undefined;
    }

    const columns = match[1].split(",").map((column) => column.trim());
    if (!columns.every((column) => /^`[a-zA-Z_][a-zA-Z0-9_]*`$/.test(column))) {
        return undefined;
    }

    const rows = match[2].trim();
    const rowPattern = /\(\s*\?(?:\s*,\s*\?)*\s*\)/g;
    const rowMatches = Array.from(rows.matchAll(rowPattern));

    // VALUES 이후의 나머지 구문이 쉼표와 공백 이외의 내용을 포함하면 거부합니다.
    if (!rowMatches.length || !/^\s*(?:,\s*)*$/.test(rows.replace(rowPattern, ""))) {
        return undefined;
    }

    if (rowMatches.some((row) => (row[0].match(/\?/g) ?? []).length !== columns.length) ||
        parameterCount !== rowMatches.length * columns.length) {
        return undefined;
    }

    return rowMatches.flatMap(() => columns.map((column) => column.slice(1, -1).toLowerCase()));
}

/**
 * Prisma 이벤트의 정수 파라미터는 문자열로 전달될 수 있습니다.
 *
 * 내부 숫자 컬럼과 페이지 조건에서만 안전한 음이 아닌 정수를
 * 허용합니다. 임의 문자열 및 소수는 변환하지 않습니다.
 */
function sanitizeInteger(value: unknown): number | undefined {
    if (typeof value === "number") {
        return Number.isSafeInteger(value) && value >= 0
            ? value
            : undefined;
    }

    if (
        typeof value !== "string" ||
        !/^(?:0|[1-9][0-9]{0,15})$/.test(value)
    ) {
        return undefined;
    }

    const parsed = Number(value);

    return Number.isSafeInteger(parsed)
        ? parsed
        : undefined;
}

/**
 * 업무 처리 일시의 형식과 실제 달력 날짜를 검증합니다.
 *
 * ISO UTC, SQL 날짜·시각, 날짜 전용 값을 허용하고
 * 원본의 시간 표현은 그대로 유지합니다.
 * 잘못된 날짜, 임의 문자열 및 오프셋 표현은 마스킹합니다.
 */
function sanitizeDateValue(
    value: unknown,
    dateOnly: boolean
): string | undefined {
    if (typeof value !== "string") {
        return undefined;
    }

    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
    const sql = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/;
    const date = /^\d{4}-\d{2}-\d{2}$/;

    let normalized: string;

    if (iso.test(value)) {
        normalized = value;
    } else if (sql.test(value)) {
        normalized = value.replace(" ", "T") + "Z";
    } else if (dateOnly && date.test(value)) {
        normalized = value + "T00:00:00.000Z";
    } else {
        return undefined;
    }

    const millis = Date.parse(normalized);

    if (!Number.isFinite(millis)) {
        return undefined;
    }

    const canonical = new Date(millis).toISOString();

    // Date.parse가 존재하지 않는 날짜나 24시를 정규화하는
    // 경우에도 원본과 비교하여 거부합니다.
    if (canonical.slice(0, 19) !== normalized.slice(0, 19)) {
        return undefined;
    }

    // DATE 컬럼은 UTC 자정에 해당하는 값만 허용합니다.
    if (dateOnly && canonical.slice(11) !== "00:00:00.000Z") {
        return undefined;
    }

    return value;
}

/**
 * 확인된 컬럼의 종류 및 실제 값 형식에 따라 표시 여부를 결정합니다.
 *
 * 허용 목록에 없는 컬럼은 자료형과 무관하게 마스킹합니다.
 * [MASKED]로 기록된 기존 로그도 그대로 보호합니다.
 */
function sanitizeParameter(
    value: unknown,
    column?: string
): SafeParameter {
    if (!column || value === MASK) {
        return MASK;
    }

    if (NUMERIC_COLUMNS.has(column) || column === "$pagination") {
        return sanitizeInteger(value) ?? MASK;
    }

    if (BOOLEAN_COLUMNS.has(column)) {
        if (typeof value === "boolean") {
            return value;
        }

        if (value === "true" || value === "false") {
            return value === "true";
        }

        const parsed = sanitizeInteger(value);

        return parsed === 0 || parsed === 1
            ? parsed
            : MASK;
    }

    if (FLAG_COLUMNS.has(column)) {
        return value === "Y" || value === "N"
            ? value
            : MASK;
    }

    if (BUSINESS_CODE_COLUMNS.has(column)) {
        return typeof value === "string" &&
            /^[A-Z0-9][A-Z0-9_-]{0,99}$/.test(value)
            ? value
            : MASK;
    }

    if (DATETIME_COLUMNS.has(column)) {
        return sanitizeDateValue(value, false) ?? MASK;
    }

    if (DATE_COLUMNS.has(column)) {
        return sanitizeDateValue(value, true) ?? MASK;
    }

    if (TEXT_COLUMNS.has(column)) {
        return typeof value === "string" &&
        value.length <= 500 &&
        !/[\u0000-\u001f\u007f]/.test(value)
            ? value
            : MASK;
    }

    return MASK;
}

/** 표시용 SQL 리터럴입니다. 임의 문자열을 SQL에 삽입하지 않습니다. */
function displayLiteral(value: SafeParameter): string {
    if (value === MASK) return "'[MASKED]'";
    if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
    if (typeof value === "number") return String(value);

    return "'" + value
        .replace(/\\/g, "\\\\")
        .replace(/'/g, "''") + "'";
}

/**
 * Prisma 이벤트의 파라미터 순서와 실제 ? 개수가 일치할 때만 바인딩합니다.
 * 안전한 값만 사용하며, 결과는 조회 및 디버깅용입니다.
 * 형식이 다르거나 순서를 확정하지 못하면 undefined를 반환해 원본 인자를 폐기합니다.
 */
export function bindSqlForDisplay(sql: string, rawParams?: string): ParameterDisplay | undefined {
    if (typeof rawParams !== "string" || rawParams.length > 100000) {
        return undefined;
    }

    try {
        const values: unknown = JSON.parse(rawParams);

        if (!Array.isArray(values)) {
            return undefined;
        }

        const tokens = tokenize(sql);
        if (!tokens) return undefined;

        const indexes = tokens.flatMap((token, index) => token.text === "?" ? [index] : []);

        if (indexes.length !== values.length) {
            return undefined;
        }

        const isInsert = /^INSERT\b/i.test(sql.trim());
        const insertColumns = isInsert ? getInsertColumns(sql, values.length) : undefined;
        const parameters = indexes.map((index, position) => sanitizeParameter(
            values[position],
            isInsert ? insertColumns?.[position] : getPredicateColumn(tokens, index)
        ));

        let boundSql = "";
        let offset = 0;

        indexes.forEach((index, position) => {
            const token = tokens[index];
            boundSql += sql.slice(offset, token.start) + displayLiteral(parameters[position]);
            offset = token.end;
        });

        return {
            sql: boundSql + sql.slice(offset),
            parameters,
        };
    } catch {
        // JSON 파싱 또는 토큰 해석에 실패해도 업무 쿼리에 영향을 주지 않습니다.
        return undefined;
    }
}
