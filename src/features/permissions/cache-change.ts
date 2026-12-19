import type { Prisma } from "@/generated/prisma/client";

import { publishPermissionChangedEvent } from "@/lib/events/event-bus";

import { createCacheChangeService } from "./cache-change-service";

/**
 * ERP 공통 캐시 변경 서비스 구성
 *
 * 기존 권한 변경 이벤트를 활용하여 AuthProvider의 현재 사용자
 * 정보 재조회 흐름을 유지합니다. 별도의 SSE 이벤트는 추가하지 않습니다.
 *
 * DB 버전 증가 함수는 ERD 및 Prisma 반영 이후 전달합니다.
 * 인증 무효화 이벤트(AUTH_INVALIDATED)는 기존 계정 서비스에서
 * 기존 인증 버전과 함께 별도로 처리해야 합니다.
 */
export function createErpCacheChangeService(
    incrementVersion: (
        tx: Prisma.TransactionClient
    ) => Promise<bigint>
) {
    return createCacheChangeService<Prisma.TransactionClient>({
        incrementVersion,
        publishPermissionChanged: publishPermissionChangedEvent,
    });
}
