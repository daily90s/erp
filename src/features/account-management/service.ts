import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";
import { getSystemManagementAccess } from "@/lib/permissions/system-management-policy";
import type { AccountLockStatus } from "@/features/account-management/types";
import {
    USER_LIST_SELECT,
    isProtectedAdmin,
} from "@/features/users/user-query";

/**
 * 관리자 전용 계정 관리 목록 조회
 *
 * - 공통 사용자 조회 필드 및 정렬 순서 유지
 * - 계정 잠금 관련 DB 컬럼 5개 추가 조회
 * - 목록 조회 시점의 유효 잠금 상태 계산
 * - 만료된 일시적 잠금은 NORMAL로 판정
 * - 조회 과정에서 DB 변경 및 이벤트 발행 없음
 * - 호출 API에서 시스템 관리 접근 권한 검사 필요
 */
export async function getUserAccounts() {
    const users = await prisma.users.findMany({
        select: {
            ...USER_LIST_SELECT,
            login_fail_count: true,
            last_login_fail_dt: true,
            is_locked: true,
            locked_dt: true,
            lock_expire_dt: true,
        },
        orderBy: {
            user_id: "desc",
        },
    });

    // 모든 계정에 동일한 조회 기준 시각을 적용합니다.
    const now = Date.now();

    return users.map((user) => {
        let accountLockStatus: AccountLockStatus = "NORMAL";

        if (user.is_locked) {
            if (user.lock_expire_dt === null) {
                // 만료 일시가 없는 잠금은 영구 잠금입니다.
                accountLockStatus = "PERMANENT";
            } else if (user.lock_expire_dt.getTime() > now) {
                // 만료 일시가 지나지 않은 경우에만 일시적 잠금입니다.
                accountLockStatus = "TEMPORARY";
            }
        }

        // 원본 DB 잠금 정보는 유지하고 유효 상태를 별도로 반환합니다.
        // Date 필드는 API JSON 응답에서 ISO 문자열로 직렬화됩니다.
        return {
            ...user,
            is_protected_admin: isProtectedAdmin(user),
            account_lock_status: accountLockStatus,
        };
    });
}

/**
 * 관리자 계정 잠금 해제
 *
 * - 시스템 관리 접근 권한 및 요청자의 인증 버전 재검증
 * - 직접 부여된 시스템 ADMIN 계정 보호 (역할 사용 여부 무관)
 * - 활성/비활성 여부와 독립적으로 잠금 해제
 * - 이미 해제되었거나 만료된 잠금은 변경하지 않음
 * - 마지막 로그인 실패 일시 및 기존 인증 버전 유지
 * - 변경자 사원 ID 및 변경 일시 기록
 * - 인증 무효화 및 권한 변경 이벤트 발행 대상 아님
 *
 * @param userId 잠금 해제 대상 사용자 ID
 * @param authenticatedUserId 인증된 요청자 사용자 ID
 * @param authenticatedAuthVersion 요청 당시 인증 버전
 */
export async function unlockUserAccount(
    userId: number,
    authenticatedUserId: number,
    authenticatedAuthVersion: number
) {
    // MySQL signed INT 및 인증 버전 범위 검증
    if (
        !Number.isSafeInteger(userId) || userId <= 0 ||
        userId > 2147483647 ||
        !Number.isSafeInteger(authenticatedUserId) ||
        authenticatedUserId <= 0 || authenticatedUserId > 2147483647 ||
        !Number.isSafeInteger(authenticatedAuthVersion) ||
        authenticatedAuthVersion < 0 || authenticatedAuthVersion > 2147483647
    ) {
        throw new Error("ACCOUNT_UNLOCK_INVALID_INPUT");
    }

    return prisma.$transaction(async (tx) => {
        /**
         * 기존 관리자 권한 변경과 동일한 공통 잠금 사용
         * ADMIN 역할 → 사용자 행 순서로 잠금을 획득합니다.
         * 요청자와 대상자가 동일하면 한 번만 잠급니다.
         * 사용자 ID 오름차순으로 잠가 잠금 순서 역전 위험을 줄입니다.
         */
        await lockAdminRole(tx);
        const userIds = [...new Set([userId, authenticatedUserId])]
            .sort((a, b) => a - b);

        for (const id of userIds) {
            await tx.$queryRaw<{ user_id: number }[]>`
                SELECT user_id FROM users
                WHERE user_id = ${id}
                FOR UPDATE
            `;
        }

        /**
         * 요청자의 최신 인증 정보 확인
         * 기존 로그인 세션은 계정 잠금만으로 무효화하지 않으므로
         * 요청자 is_locked 여부는 검사하지 않습니다.
         */
        const actor = await tx.users.findUnique({
            where: { user_id: authenticatedUserId },
            select: {
                employee_id: true,
                is_active: true,
                auth_version: true,
                password_change_required: true,
            },
        });

        if (!actor || !actor.is_active || actor.password_change_required ||
            actor.auth_version !== authenticatedAuthVersion) {
            throw new Error("ACCOUNT_UNLOCK_UNAUTHORIZED");
        }

        // 기존 시스템 관리 정책을 동일한 트랜잭션에서 재검증합니다.
        const access = await getSystemManagementAccess(authenticatedUserId, tx);
        if (!access.canAccessSystemManagement) {
            throw new Error("ACCOUNT_UNLOCK_FORBIDDEN");
        }

        const target = await tx.users.findUnique({
            where: { user_id: userId },
            select: {
                user_id: true,
                is_locked: true,
                lock_expire_dt: true,
                user_roles: {
                    select: {
                        roles: {
                            select: { role_code: true, is_system: true },
                        },
                    },
                },
            },
        });

        if (!target) {
            throw new Error("ACCOUNT_UNLOCK_NOT_FOUND");
        }

        // 비활성 ADMIN 역할도 보호 대상으로 분류합니다.
        const isProtectedAdmin = target.user_roles.some(
            ({ roles }) => roles.role_code === "ADMIN" && roles.is_system
        );
        if (isProtectedAdmin && !access.isAdmin) {
            throw new Error("ACCOUNT_UNLOCK_ADMIN_PROTECTED");
        }

        /**
         * 행 잠금 획득 이후의 시각으로 유효한 잠금인지 확인합니다.
         * 만료된 일시적 잠금은 로그인 시 자동 초기화되므로
         * 관리자 요청으로 감사 컬럼을 변경하지 않습니다.
         */
        const now = new Date();
        if (!target.is_locked || (target.lock_expire_dt !== null &&
            target.lock_expire_dt.getTime() <= now.getTime())) {
            throw new Error("ACCOUNT_UNLOCK_NOT_LOCKED");
        }

        /**
         * 잠금 관련 네 개 컬럼만 초기화합니다.
         * last_login_fail_dt, last_login_dt, is_active,
         * password_change_required, auth_version은 유지합니다.
         * 감사 컬럼에는 요청자의 사원 ID를 기록합니다.
         */
        await tx.users.update({
            where: { user_id: target.user_id },
            data: {
                login_fail_count: 0,
                is_locked: false,
                locked_dt: null,
                lock_expire_dt: null,
                update_user: actor.employee_id,
                update_dt: now,
            },
        });

        return { userId: target.user_id, isUnlocked: true };
    });
}
