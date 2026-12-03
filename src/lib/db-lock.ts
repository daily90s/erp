import type { Prisma } from "@/generated/prisma/client";

/**
 * ADMIN 시스템 권한 행 잠금
 *
 * - 관리자 권한 해제 및 계정 상태 변경 요청 직렬화
 * - 동시 요청에 의한 마지막 활성 관리자 상실 방지
 * - 전달받은 트랜잭션 객체를 사용하여 행 잠금 수행
 * - 트랜잭션 완료 또는 롤백 시 잠금 자동 해제
 *
 * @param tx Prisma 트랜잭션 객체
 */
export async function lockAdminRole(
    tx: Prisma.TransactionClient
): Promise<void> {
    const roles = await tx.$queryRaw<
        { role_id: number }[]
    >`
        SELECT role_id
        FROM roles
        WHERE role_code = 'ADMIN'
        FOR UPDATE
    `;

    /**
     * ADMIN 시스템 권한 존재 여부 확인
     */
    if (roles.length !== 1) {
        throw new Error("ADMIN_ROLE_NOT_FOUND");
    }
}