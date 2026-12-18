/**
 * ERP 실시간 이벤트 Redis 채널
 */
export const ERP_EVENT_CHANNEL = "erp:events";

/**
 * ERP 실시간 이벤트 유형
 *
 * - PERMISSION_CHANGED: 사용자 권한 변경
 * - AUTH_INVALIDATED: 기존 사용자 인증 무효화
 */
export const ERP_EVENT_TYPES = {
    PERMISSION_CHANGED: "permission-changed",
    AUTH_INVALIDATED: "auth-invalidated",
    SCHEDULE_CHANGED: "schedule-changed",
    NOTIFICATION_CHANGED: "notification-changed",
} as const;

/**
 * 권한 변경 이벤트 데이터
 */
export interface PermissionChangedEventData {
    changedAt: string;
}

/**
 * 인증 무효화 이벤트 데이터
 *
 * authVersion:
 * 인증 무효화 처리 이후 DB에 저장된 새로운 인증 버전입니다.
 *
 * SSE 연결에 저장된 인증 버전과 비교하여
 * 이전 인증 버전으로 연결된 SSE만 종료합니다.
 *
 * changedAt:
 * 인증 무효화 처리 시각입니다.
 * ISO 8601 형식의 문자열을 사용합니다.
 */
export interface AuthInvalidatedEventData {
    authVersion: number;
    changedAt: string;
}

/**
 * ERP 실시간 이벤트 유형별 데이터 정의
 *
 * 신규 이벤트 추가 시 해당 이벤트의
 * 데이터 타입을 함께 정의한다.
 */
export interface ErpEventDataMap {
    [ERP_EVENT_TYPES.PERMISSION_CHANGED]:
        PermissionChangedEventData;

    [ERP_EVENT_TYPES.AUTH_INVALIDATED]:
        AuthInvalidatedEventData;

    [ERP_EVENT_TYPES.SCHEDULE_CHANGED]:
        ScheduleChangedEventData;

    [ERP_EVENT_TYPES.NOTIFICATION_CHANGED]:
        NotificationChangedEventData;
}

/**
 * ERP 실시간 이벤트 유형
 */
export type ErpEventType = keyof ErpEventDataMap;

/**
 * ERP 실시간 이벤트 전달 대상
 *
 * - USERS: 지정된 사용자에게 전달
 * - ALL: 전체 사용자에게 전달
 */
export type ErpEventTarget =
    | {
    scope: "USERS";
    userIds: number[];
}
    | {
    scope: "ALL";
};

/**
 * ERP 실시간 이벤트 메시지
 *
 * 이벤트 유형에 따라 대응하는 데이터 타입을 적용한다.
 */
export type ErpEvent = {
    [K in ErpEventType]: {
        type: K;
        target: ErpEventTarget;
        data: ErpEventDataMap[K];
    };
}[ErpEventType];

/**
 * 일정 변경 이벤트 데이터
 *
 * 실제 일정 정보는 전달하지 않고
 * 일정 재조회에 필요한 변경 알림만 전달한다.
 */
export interface ScheduleChangedEventData {
    changedAt: string;
}

/**
 * 공통 알림 변경 이벤트
 *
 * 실제 본문과 수신자 정보는 전송하지 않는다.
 * 신규 생성, 읽음 처리, Redis 복구를 구분하여
 * 브라우저의 알림 목록 재조회 및 팝업 표시를 제어한다.
 */
export type NotificationChangedEventData =
    | { action: "CREATED"; notificationId: number; changedAt: string }
    | { action: "READ" | "RESYNC"; changedAt: string };
