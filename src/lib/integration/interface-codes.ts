/**
 * ERP 연계 공통코드
 *
 * Oracle IF_HUB 및 ERP 공통코드 테이블과
 * 동일한 코드 값을 사용한다.
 */

/** 연계 대상 시스템 */
export const EXTERNAL_SYSTEM = {
    ERP: "ERP",
    ITSM: "ITSM",
    DEVOPS: "DEVOPS",
    JENKINS: "JENKINS",
    INTERFACE: "INTERFACE",
} as const;

/** 연계 방향 - 현재 시스템 기준 */
export const INTERFACE_DIRECTION = {
    SEND: "SEND",
    RECV: "RECV",
} as const;

/** 업무 데이터 변경 유형 */
export const INTERFACE_OPERATION = {
    INSERT: "INSERT",
    UPDATE: "UPDATE",
    CANCEL: "CANCEL",
    DEACTIVATE: "DEACTIVATE",
    UPSERT: "UPSERT",
    EVENT: "EVENT",
} as const;

/** 인터페이스 처리 단계 */
export const INTERFACE_PROCESS_TYPE = {
    PREPARE: "PREPARE",
    SEND: "SEND",
    RECEIVE: "RECEIVE",
    APPLY: "APPLY",
    ACK: "ACK",
    RETRY: "RETRY",
} as const;

/** 인터페이스 처리 상태 */
export const INTERFACE_STATUS = {
    PENDING: "PENDING",
    PROCESSING: "PROCESSING",
    SENT: "SENT",
    RECEIVED: "RECEIVED",
    APPLIED: "APPLIED",
    ACKED: "ACKED",
    RETRY: "RETRY",
    FAILED: "FAILED",
    SKIPPED: "SKIPPED",
} as const;

/** 배치 작업 유형 */
export const BATCH_JOB_TYPE = {
    INTERFACE_SEND: "INTERFACE_SEND",
    INTERFACE_APPLY: "INTERFACE_APPLY",
    BUSINESS: "BUSINESS",
    INTERFACE_RECV: "INTERFACE_RECV",
} as const;

/** 배치 실행 유형 */
export const BATCH_EXECUTION_TYPE = {
    SCHEDULED: "SCHEDULED",
    MANUAL: "MANUAL",
    RETRY: "RETRY",
} as const;

/** 배치 실행 상태 */
export const BATCH_EXECUTION_STATUS = {
    PENDING: "PENDING",
    RUNNING: "RUNNING",
    SUCCESS: "SUCCESS",
    FAILED: "FAILED",
    PARTIAL: "PARTIAL",
    CANCELLED: "CANCELLED",
    ABORTED: "ABORTED",
} as const;

/** 처리 요청 출처 */
export const PROCESS_SOURCE = {
    MANUAL: "MANUAL",
    BATCH: "BATCH",
    ERP: "ERP",
    ITSM: "ITSM",
    DEVOPS: "DEVOPS",
    JENKINS: "JENKINS",
} as const;

/**
 * 상수 객체의 Value를 타입으로 추출한다.
 */
type ValueOf<T> = T[keyof T];

export type ExternalSystemCode =
    ValueOf<typeof EXTERNAL_SYSTEM>;

export type InterfaceDirectionCode =
    ValueOf<typeof INTERFACE_DIRECTION>;

export type InterfaceOperationCode =
    ValueOf<typeof INTERFACE_OPERATION>;

export type InterfaceProcessTypeCode =
    ValueOf<typeof INTERFACE_PROCESS_TYPE>;

export type InterfaceStatusCode =
    ValueOf<typeof INTERFACE_STATUS>;

export type BatchJobTypeCode =
    ValueOf<typeof BATCH_JOB_TYPE>;

export type BatchExecutionTypeCode =
    ValueOf<typeof BATCH_EXECUTION_TYPE>;

export type BatchExecutionStatusCode =
    ValueOf<typeof BATCH_EXECUTION_STATUS>;

export type ProcessSourceCode =
    ValueOf<typeof PROCESS_SOURCE>;