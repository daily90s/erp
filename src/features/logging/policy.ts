/**
 * 로그 관리 메뉴 및 상세 조회 권한
 *
 * 시스템 관리 영역에서만 서버 로그 조회를 허용합니다.
 * 로그 수정, 삭제, 다운로드 및 실행 권한은 제공하지 않습니다.
 */
export const LOG_MENU_CODE = "SYS_LOG";

export const LOG_PERMISSION_CODES = {
    READ: "SYS_LOG_READ",
} as const;

/**
 * 조회 가능한 실행 프로세스 및 로그 분류
 *
 * 요청자가 서버의 임의 디렉터리나 파일을 지정하지 못하도록
 * 기존 Winston의 기본 저장 구조에 해당하는 값만 허용합니다.
 */
export const LOG_PROCESSES = [
    "web",
    "worker",
] as const;

export const LOG_CATEGORIES = [
    "application",
    "access",
    "error",
    "sql",
] as const;

export const LOG_LEVELS = [
    "debug",
    "info",
    "warn",
    "error",
    "fatal",
] as const;

/**
 * 로그 조회 자원 제한
 *
 * 한 번의 조회에서 파일 전체를 무제한 적재하지 않으며,
 * 제한에 도달하면 일부 조회 결과임을 응답에 명시합니다.
 * 압축 해제 크기와 일반 파일 조회 크기에도 동일한 제한을 적용합니다.
 */
export const LOG_VIEWER_LIMITS = {
    DEFAULT_PAGE_SIZE: 30,
    MAX_PAGE_SIZE: 50,
    MAX_FILES: 64,
    MAX_SCAN_BYTES: 32 * 1024 * 1024,
    MAX_FILE_BYTES: 16 * 1024 * 1024,
    MAX_LINE_BYTES: 128 * 1024,
    MAX_LINES: 50_000,
    MAX_CONCURRENT_READS: 2,
    MAX_DURATION_MS: 3_000,
    MAX_KEYWORD_LENGTH: 100,
} as const;
