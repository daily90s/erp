/**
 * 서버 연결 점검 결과
 */
// AVAILABLE: 점검 성공 / UNAVAILABLE: 응답 실패 또는 제한 시간 초과
export type ServiceStatus = "AVAILABLE" | "UNAVAILABLE";

/**
 * SSE 연결 상태는 현재 브라우저의 EventProvider에서 별도로 확인한다.
 */
export interface SystemStatus {
    // MySQL 쿼리 응답 상태
    database: ServiceStatus;
    // Redis 명령 실행용 클라이언트의 PING 응답 상태
    redis: ServiceStatus;
    // Redis Pub/Sub 구독용 클라이언트의 명령 실행 가능 여부
    redisSubscriberReady: boolean;
    // 서버 점검 완료 시각 (ISO 8601 형식)
    checkedAt: string;
}
