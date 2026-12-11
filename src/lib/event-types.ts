/**
 * ERP 실시간 이벤트 Redis 채널
 */
export const ERP_EVENT_CHANNEL = "erp:events";

/**
 * ERP 실시간 이벤트 유형
 */
export const ERP_EVENT_TYPES = {
    PERMISSION_CHANGED: "permission-changed",
} as const;

/**
 * 권한 변경 이벤트 데이터
 */
export interface PermissionChangedEventData {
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