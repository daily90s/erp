/**
 * 공통 로그 레벨입니다.
 * Winston의 기본 npm 로그 레벨 중 ERP에서 사용하는 다섯 가지로 제한합니다.
 */
export type LogLevel = "debug" | "info" | "warn" | "error" | "fatal";

/**
 * 로그 파일 분류입니다. 오류는 별도의 error 파일에 기록합니다.
 */
export type LogCategory = "application" | "access" | "error" | "sql";

/**
 * 로그에 기록할 수 있는 부가 정보입니다.
 *
 * 요청 본문, 쿠키, 토큰, SQL 인자 등의 임의 객체는 허용하지 않습니다.
 * 문자열 필드에는 애플리케이션에서 정의한 식별자만 전달합니다.
 */
export interface LogMetadata {
    requestId?: string;
    method?: string;
    route?: string;
    userId?: number;
    module?: string;
    model?: string;
    operation?: string;
    status?: number;
    durationMs?: number;
    totalMenuCount?: number;
    activeMenuCount?: number;
    inactiveMenuCount?: number;
    totalPermissionCount?: number;
    activePermissionCount?: number;
    inactivePermissionCount?: number;
    notificationJobId?: number;
    scheduleId?: number;
    selected?: number;
    claimed?: number;
    sent?: number;
    cancelled?: number;
    skipped?: number;
    errors?: number;
    processed?: number;
    nextCursor?: number;
    pollIntervalMs?: number;
}
