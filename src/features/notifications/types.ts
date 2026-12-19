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

/**
 * 트랜잭션 내부 공통 알림 생성 결과
 *
 * notificationId는 실제 저장된 공통 알림의 식별값이며,
 * userIds는 수신자 테이블에 저장된 사용자 계정 ID 목록입니다.
 * 트랜잭션 커밋이 완료된 이후에만 이벤트 발행에 사용합니다.
 */
export interface CreatedNotificationResult {
    notificationId: number;
    userIds: readonly number[];
}

/** 개별 또는 전체 읽음 처리 요청 */
export type NotificationReadInput =
    | { action: "ONE"; notificationId: number }
    | { action: "ALL" };
