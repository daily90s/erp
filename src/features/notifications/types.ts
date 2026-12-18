/**
 * 공통 알림 API 응답 모델
 * DB 날짜는 ISO 8601 문자열, 수신자 식별자는 서버 인증 정보로 관리한다.
 */
export interface NotificationItem {
    notification_id: number;
    notification_type: string;
    notification_title: string;
    notification_message: string;
    source_type: string | null;
    source_id: number | null;
    target_path: string | null;
    create_dt: string;
    read_dt: string | null;
}

/** 알림 목록 + 전체 미읽음 개수 및 최신 미읽음 3건 */
export interface NotificationList {
    items: NotificationItem[];
    unreadCount: number;
    latestUnread: NotificationItem[];
    nextCursor: number | null;
}

/**
 * 서버 내부 업무 서비스에서 전달하는 알림 생성 데이터
 * userIds는 사원 ID가 아니라 사용자 계정 ID이다.
 * actorEmployeeId는 감사 컬럼에 기록할 사원 ID이며 시스템 발행은 null이다.
 */
export interface CreateNotificationInput {
    notificationType: string;
    title: string;
    message: string;
    sourceType?: string | null;
    sourceId?: number | null;
    targetPath?: string | null;
    userIds: readonly number[];
    actorEmployeeId?: number | null;
}

/** 개별 또는 전체 읽음 처리 요청 */
export type NotificationReadInput =
    | { action: "ONE"; notificationId: number }
    | { action: "ALL" };
