import {
    createRedisCache,
} from "./cache-service";

/**
 * ERP 서버 공통 캐시 인스턴스
 *
 * 기존 Redis 명령 클라이언트를 재사용합니다.
 * Pub/Sub 구독 연결과는 분리된 일반 명령 연결을 사용합니다.
 * 사용자 기본 정보 및 유효 권한 조회에서 공통으로 사용합니다.
 */
export const redisCache = createRedisCache(async () => {

    // 지연 로딩: 캐시 사용 전 연결 설정 오류가 서버 시작을 막지 않도록 합니다.
    const { getRedisClient } = await import("./client");
    const client = await getRedisClient();

    return {
        get: (key) => client.get(key),

        // 값과 만료 시간을 원자적으로 등록합니다.
        setWithTtl: (key, seconds, value) =>
            client.sendCommand(["SET", key, value, "EX", String(seconds)]),

        del: (key) => client.del(key),
    };
});
