import { prisma } from "@/lib/database/prisma";
import { getRedisClient } from "@/lib/redis/client";
import { isRedisSubscriberReady } from "@/lib/redis/pubsub";

import type {
    ServiceStatus,
    SystemStatus,
} from "@/features/system-status/types";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 개별 시스템 연결 점검 최대 대기 시간 (2초)
 * 장애가 발생한 서비스 때문에 상태 조회 요청이 장시간 지연되지 않도록 한다.
 */
const CHECK_TIMEOUT_MS = 2000;

/**
 * 연결 점검 대기 시간 제한
 *
 * 기존 연결 및 자동 재연결 작업을 중단하지 않는다.
 * 점검 실패는 상태값으로 반환하고 상세 오류를 노출하지 않는다.
 */
async function checkService(
    check: () => Promise<boolean>,
): Promise<ServiceStatus> {
    // 점검 종료 후 타임아웃 타이머를 해제하기 위한 참조
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        // 실제 점검과 타임아웃 중 먼저 완료되는 결과를 사용한다.
        // 타임아웃은 원본 DB/Redis 작업 자체를 취소하지 않는다.
        const available = await Promise.race([
            check(),
            new Promise<boolean>(resolve => {
                timer = setTimeout(() => resolve(false), CHECK_TIMEOUT_MS);
            }),
        ]);

        // 서비스별 점검 성공 여부를 공통 상태 코드로 변환한다.
        return available ? "AVAILABLE" : "UNAVAILABLE";
    } catch {
        // 연결 오류나 명령 실행 실패는 점검 실패로 처리한다.
        return "UNAVAILABLE";
    } finally {
        // 성공·실패 여부에 관계없이 남은 타이머 리소스를 정리한다.
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

/**
 * 기존 Prisma 연결을 사용한 MySQL 점검
 */
async function checkDatabase(): Promise<boolean> {
    // 업무 테이블을 조회하지 않는 최소 쿼리로 실제 DB 응답을 확인한다.
    await prisma.$queryRaw`SELECT 1`;
    return true;
}

/**
 * 기존 Redis 클라이언트를 재사용해 명령 응답을 확인한다.
 * 연결되지 않은 경우 기존 클라이언트의 연결 정책을 따른다.
 */
async function checkRedis(): Promise<boolean> {
    // 전역으로 관리되는 기존 Redis 명령용 클라이언트를 획득한다.
    const redis = await getRedisClient();

    // 연결 플래그뿐 아니라 실제 명령에 대한 PONG 응답을 확인한다.
    return (await redis.ping()) === "PONG";
}

/**
 * MySQL 및 Redis 상태 조회
 */
async function getSystemStatus(): Promise<SystemStatus> {
    // 서로 독립적인 시스템 점검을 병렬 처리하여 전체 대기 시간을 줄인다.
    const [database, redis] = await Promise.all([
        checkService(checkDatabase),
        checkService(checkRedis),
    ]);

    return {
        database,
        redis,
        // 기존 Pub/Sub 구독 클라이언트의 상태만 읽는다. 추가 구독 연결은 생성하지 않는다.
        redisSubscriberReady: isRedisSubscriberReady(),
        // 두 점검의 결과가 확정된 시각을 기록한다.
        checkedAt: new Date().toISOString(),
    };
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetSystemStatus = withServiceLogging(
    "SYSTEM_STATUS",
    "getSystemStatus",
    getSystemStatus
);
export { tracedGetSystemStatus as getSystemStatus };
