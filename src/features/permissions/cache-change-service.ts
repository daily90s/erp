import type { ErpEventTarget } from "../../lib/events/types";

import { logger } from "@/lib/logging/logger";

/**
 * 사용자 정보 및 권한 변경 작업 결과
 *
 * 실제 변경이 없는 요청에는 버전 증가 및 재조회 이벤트가 필요하지 않습니다.
 * 변경 대상이 불확실한 경우 전체 사용자에게 재조회 신호를 전달합니다.
 * 영향을 받는 사용자가 없으면 USERS의 빈 목록을 반환할 수 있습니다.
 */
export type CacheChangeResult<T> =
    | {
        changed: false;
        value: T;
    }
    | {
        changed: true;
        value: T;
        target: ErpEventTarget;
    };

/** DB 트랜잭션 완료 이후 필요한 후속 처리 정보 */
interface CommittedCacheChange<T> {
    value: T;
    target: ErpEventTarget | null;
}

/**
 * 기존 Prisma 트랜잭션 실행 함수에 연결하기 위한 인터페이스
 *
 * 호출자가 기존 업무 트랜잭션의 실행 옵션을 그대로 지정할 수 있도록
 * 트랜잭션 생성 자체는 이 모듈에 포함하지 않습니다.
 */
type RunTransaction<Tx, T> = (
    work: (tx: Tx) => Promise<CommittedCacheChange<T>>
) => Promise<CommittedCacheChange<T>>;

/** DB 버전 증가 및 기존 권한 재조회 이벤트 발행 의존성 */
interface CacheChangeDependencies<Tx> {

    /**
     * 업무 데이터를 수정한 동일 트랜잭션에서
     * 공통 캐시 데이터 버전을 원자적으로 증가시키는 함수
     */
    incrementVersion: (tx: Tx) => Promise<bigint>;

    /** 기존 PERMISSION_CHANGED 이벤트 발행 함수 */
    publishPermissionChanged: (target: ErpEventTarget) => Promise<void>;
}

/**
 * 변경 영향을 받는 사용자 목록 정규화
 *
 * 이벤트 대상은 화면 갱신 범위를 지정하는 용도입니다.
 * 전역 DB 버전은 전달 대상의 수와 관계없이 증가합니다.
 */
function normalizeTarget(
    target: ErpEventTarget
): ErpEventTarget | null {

    if (target.scope === "ALL") {
        return { scope: "ALL" };
    }

    if (
        target.scope !== "USERS" ||
        !Array.isArray(target.userIds) ||
        target.userIds.some((id) =>
            !Number.isSafeInteger(id) || id <= 0
        )
    ) {
        throw new Error("유효하지 않은 캐시 변경 전달 대상입니다.");
    }

    const userIds = [...new Set(target.userIds)];

    return userIds.length === 0
        ? null
        : { scope: "USERS", userIds };
}

/**
 * 사용자 기본 정보 및 유효 권한 캐시 변경 관리
 *
 * 1. 기존 업무 트랜잭션에서 실제 데이터 변경
 * 2. 같은 트랜잭션에서 공통 DB 버전 증가
 * 3. DB 커밋 확인
 * 4. 기존 SSE 재조회 이벤트 발행
 *
 * 버전 증가 실패 시 업무 변경을 함께 롤백해야 합니다.
 * Redis 이벤트 발행 실패로 이미 커밋된 업무 변경을 실패 처리하지 않습니다.
 * 이전 버전의 Redis 키는 삭제하지 않고 TTL로 정리합니다.
 *
 * 실제 Prisma 버전 증가 구현 및 기존 변경 서비스 연결은
 * ERD와 Prisma 반영 이후 최종 통합 단계에서 진행합니다.
 */
export function createCacheChangeService<Tx>(
    dependencies: CacheChangeDependencies<Tx>
) {

    return async function executeCacheChange<T>(
        runTransaction: RunTransaction<Tx, T>,
        change: (tx: Tx) => Promise<CacheChangeResult<T>>
    ): Promise<T> {

        const committed = await runTransaction(async (tx) => {

            // 기존 업무 데이터의 변경과 변경 여부 확인
            const result = await change(tx);

            if (!result.changed) {
                return {
                    value: result.value,
                    target: null,
                };
            }

            // 잘못된 이벤트 대상은 DB 커밋 전에 검증합니다.
            const target = normalizeTarget(result.target);

            // 동일한 트랜잭션 객체를 사용하여 버전을 증가시킵니다.
            const version = await dependencies.incrementVersion(tx);

            if (
                typeof version !== "bigint" ||
                version <= BigInt(0)
            ) {
                throw new Error("공통 캐시 데이터 버전 증가에 실패했습니다.");
            }

            return {
                value: result.value,
                target,
            };
        });

        // 트랜잭션 성공 후에만 브라우저의 재조회를 요청합니다.
        if (committed.target !== null) {
            try {
                await dependencies.publishPermissionChanged(
                    committed.target
                );
            } catch (error) {
                // DB 버전은 이미 커밋되었으므로 이전 캐시를 다시 사용하지 않습니다.
                logger.error("[Cache Change] 사용자 정보 재조회 이벤트 발행 실패", error, { module: "PERMISSIONS" });
            }
        }

        // 기존 업무 API 응답 형식을 그대로 반환합니다.
        return committed.value;
    };
}
