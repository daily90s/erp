import { prisma } from "@/lib/database/prisma";
import { redisCache } from "@/lib/redis/cache";

import { getEffectivePermissions } from "./service";
import { createEffectivePermissionsCache } from "./cache-service";

/**
 * 사용자 유효 권한 캐시 인스턴스
 *
 * 캐시 미적중 시 기존 권한 계산 함수를 일관된 DB 조회 시점에서
 * 실행하도록 트랜잭션을 사용합니다.
 *
 * 공통 인증 후 조회 서비스(cache-read.ts)에서 DB 버전과 함께 호출합니다.
 * 기존 업무 트랜잭션 내부 권한 계산은 직접 DB 조회를 유지합니다.
 */
export const getCachedEffectivePermissions =
    createEffectivePermissionsCache(
        redisCache,
        (userId) => prisma.$transaction(
            (tx) => getEffectivePermissions(userId, tx),
            { isolationLevel: "RepeatableRead" }
        )
    );
