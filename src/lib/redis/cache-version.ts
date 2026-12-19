import { prisma } from "@/lib/database/prisma";
import type { Prisma } from "@/generated/prisma/client";

/**
 * 사용자 기본 정보 및 유효 권한 캐시의 DB 관리 코드
 *
 * 초기 데이터로 생성한 cache_versions 행을 사용합니다.
 * 업무 공통코드 및 JWT 인증 버전과는 별개의 내부 식별값입니다.
 */
export const AUTH_CACHE_VERSION_CODE = "AUTH_PERMISSION";

/**
 * 현재 DB 기준 공통 캐시 데이터 버전 조회
 *
 * Redis에는 데이터 버전의 최종 기준값을 저장하지 않습니다.
 * 관리 행이 없거나 유효하지 않다면 캐시 사용을 건너뜁니다.
 * DB 조회 오류는 호출자에게 전달하여 별도로 처리합니다.
 */
export async function getAuthCacheVersion(
    db: Prisma.TransactionClient = prisma
): Promise<bigint | null> {

    const row = await db.cache_versions.findUnique({
        where: {
            cache_code: AUTH_CACHE_VERSION_CODE,
        },
        select: {
            data_version: true,
        },
    });

    if (!row || row.data_version < BigInt(1)) {
        return null;
    }

    return row.data_version;
}

/**
 * 동일 DB 트랜잭션에서 공통 캐시 데이터 버전 증가
 *
 * 변경 작업에 사용한 tx를 반드시 전달합니다.
 * 버전 증가 실패 시 업무 변경도 함께 롤백되어야 합니다.
 * DB의 원자적 increment를 사용하여 동시 변경에서 증가값을 잃지 않습니다.
 * 관리 행이 없는 경우 자동 생성하지 않고 오류를 전달합니다.
 *
 * employeeId는 감사 컬럼에 기록할 사원 ID이며,
 * 시스템 작업의 경우 null을 전달합니다.
 */
export async function incrementAuthCacheVersion(
    tx: Prisma.TransactionClient,
    employeeId: number | null = null
): Promise<bigint> {

    if (
        employeeId !== null &&
        (!Number.isSafeInteger(employeeId) || employeeId <= 0)
    ) {
        throw new Error("유효하지 않은 캐시 버전 변경 사원 ID입니다.");
    }

    const result = await tx.cache_versions.update({
        where: {
            cache_code: AUTH_CACHE_VERSION_CODE,
        },
        data: {
            data_version: {
                increment: BigInt(1),
            },
            update_user: employeeId,
            update_dt: new Date(),
        },
        select: {
            data_version: true,
        },
    });

    if (result.data_version < BigInt(2)) {
        throw new Error("유효하지 않은 캐시 데이터 버전입니다.");
    }

    return result.data_version;
}

/**
 * 요청자 사용자 ID를 감사용 사원 ID로 변환하여 버전 증가
 *
 * 업무 서비스에서 사용자 ID를 사용하는 경우 호출합니다.
 * 감사 FK에 사용자 ID를 직접 저장하지 않습니다.
 */
export async function incrementAuthCacheVersionForUser(
    tx: Prisma.TransactionClient,
    userId: number
): Promise<bigint> {

    if (!Number.isSafeInteger(userId) || userId <= 0) {
        throw new Error("유효하지 않은 캐시 버전 변경 사용자 ID입니다.");
    }

    const actor = await tx.users.findUnique({
        where: {
            user_id: userId,
        },
        select: {
            employee_id: true,
        },
    });

    if (!actor) {
        throw new Error("캐시 버전 변경 사용자를 찾을 수 없습니다.");
    }

    return incrementAuthCacheVersion(tx, actor.employee_id);
}
