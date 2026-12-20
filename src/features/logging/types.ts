import type {
    LOG_CATEGORIES,
    LOG_LEVELS,
    LOG_PROCESSES,
} from "./policy";

import type {
    LogMetadata,
} from "../../lib/logging/types";

/**
 * 기존 로깅 정책에 정의된 조회 대상
 */
export type LogProcess = typeof LOG_PROCESSES[number];

export type LogCategory = typeof LOG_CATEGORIES[number];

export type LogLevel = typeof LOG_LEVELS[number];

/**
 * 다음 페이지의 시작 위치
 *
 * 동일한 시간에 생성된 로그도 구분할 수 있도록
 * 기록 시각과 파일 내 위치를 기반으로 생성한 식별값을 사용합니다.
 */
export interface LogCursor {
    timestamp: string;
    id: string;
}

/**
 * 서버 로그 조회 조건
 *
 * date는 한국 기준 달력 날짜이며,
 * 서버에서 UTC 조회 시작 및 종료 시각으로 변환합니다.
 */
export interface LogQuery {
    date: string;
    process: LogProcess | "all";
    category: LogCategory | "all";
    level: LogLevel | "all";
    requestId?: string;
    keyword?: string;
    limit: number;
    cursor: LogCursor | null;
}

/**
 * 화면에 반환할 로그 기록
 *
 * 서버 로그 파일의 원본 객체 전체를 반환하지 않고
 * 공통 로깅 정책에서 허용한 필드만 전달합니다.
 */
export interface LogItem extends LogMetadata {
    id: string;
    timestamp: string;
    process: LogProcess;
    category: LogCategory;
    level: LogLevel;
    message: string;
    errorType?: string;
    stackFrames?: string[];
    sql?: string;
    sqlTemplate?: string;
    parameters?: (number | boolean | string)[];
}

/**
 * 로그 조회 결과
 *
 * 전체 로그 건수를 계산하지 않습니다.
 * hasMore는 현재 조회한 범위에서 이후 기록이 확인된 경우에만 true입니다.
 * partial은 파일 회전, 읽기 장애 또는 자원 제한에 의해
 * 검색 대상의 일부를 확인하지 못했음을 의미합니다.
 */
export interface LogList {
    items: LogItem[];
    hasMore: boolean;
    nextCursor: string | null;
    partial: boolean;
    scannedFiles: number;
}
