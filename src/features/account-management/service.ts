import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";
import { getSystemManagementAccess } from "@/lib/permissions/system-management-policy";
import type { AccountLockStatus } from "@/features/account-management/types";
import {
    USER_LIST_SELECT,
    isProtectedAdmin,
} from "@/features/users/user-query";
import bcrypt from "bcryptjs";

import { withServiceLogging } from "@/lib/logging/service-logger";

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
async function getUserAccounts() {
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
async function unlockUserAccount(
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

/**
 * 사용자 비밀번호 초기화
 *
 * - 시스템 관리 접근 권한 및 요청자의 인증 버전 재검증
 * - 기존 ADMIN 계정 보호 정책 적용
 * - 최초 로그인 비밀번호와 동일한 초기 비밀번호 적용
 * - bcrypt Salt Rounds 12 적용
 * - 다음 로그인 시 비밀번호 강제 변경
 * - 인증 버전 증가를 통한 기존 로그인 세션 무효화
 * - 기존 계정 활성 상태 및 잠금 상태 유지
 * - 수정자 사원 ID 및 수정 일시 기록
 *
 * 인증 무효화 이벤트는 트랜잭션 완료 이후
 * 호출 API에서 발행합니다.
 *
 * @param userId 초기화 대상 사용자 ID
 * @param authenticatedUserId 인증된 요청자 사용자 ID
 * @param authenticatedAuthVersion 요청 당시 인증 버전
 */
async function resetUserPassword(
    userId: number,
    authenticatedUserId: number,
    authenticatedAuthVersion: number
) {
    /**
     * MySQL signed INT 및 인증 버전 범위 검증
     */
    if (
        !Number.isSafeInteger(userId) ||
        userId <= 0 ||
        userId > 2147483647 ||
        !Number.isSafeInteger(authenticatedUserId) ||
        authenticatedUserId <= 0 ||
        authenticatedUserId > 2147483647 ||
        !Number.isSafeInteger(authenticatedAuthVersion) ||
        authenticatedAuthVersion < 0 ||
        authenticatedAuthVersion > 2147483647
    ) {
        throw new Error(
            "ACCOUNT_PASSWORD_RESET_INVALID_INPUT"
        );
    }

    return prisma.$transaction(async (tx) => {
        /**
         * 기존 계정 관리 기능과 동일한 공통 잠금 사용
         *
         * ADMIN 역할 → 사용자 행 순서로 잠금 획득
         * 사용자 ID 오름차순으로 잠금 순서 통일
         */
        await lockAdminRole(tx);

        const userIds = [
            ...new Set([
                userId,
                authenticatedUserId,
            ]),
        ].sort((a, b) => a - b);

        for (const id of userIds) {
            await tx.$queryRaw<{ user_id: number }[]>`
                SELECT user_id
                FROM users
                WHERE user_id = ${id}
                FOR UPDATE
            `;
        }

        /**
         * 요청자의 최신 인증 정보 확인
         */
        const actor = await tx.users.findUnique({
            where: {
                user_id: authenticatedUserId,
            },
            select: {
                employee_id: true,
                is_active: true,
                auth_version: true,
                password_change_required: true,
            },
        });

        if (
            !actor ||
            !actor.is_active ||
            actor.password_change_required ||
            actor.auth_version !== authenticatedAuthVersion
        ) {
            throw new Error(
                "ACCOUNT_PASSWORD_RESET_UNAUTHORIZED"
            );
        }

        /**
         * 시스템 관리 접근 권한 재검증
         */
        const access = await getSystemManagementAccess(
            authenticatedUserId,
            tx
        );

        if (!access.canAccessSystemManagement) {
            throw new Error(
                "ACCOUNT_PASSWORD_RESET_FORBIDDEN"
            );
        }

        /**
         * 비밀번호 초기화 대상 사용자 조회
         */
        const target = await tx.users.findUnique({
            where: {
                user_id: userId,
            },
            select: {
                user_id: true,
                employee_id: true,
                auth_version: true,
                user_roles: {
                    select: {
                        roles: {
                            select: {
                                role_code: true,
                                is_system: true,
                            },
                        },
                    },
                },
            },
        });

        if (!target) {
            throw new Error(
                "ACCOUNT_PASSWORD_RESET_NOT_FOUND"
            );
        }

        /**
         * ADMIN 계정 보호
         *
         * 역할 사용 여부와 관계없이
         * 직접 부여된 시스템 ADMIN 계정을 보호합니다.
         */
        const isProtectedAdmin = target.user_roles.some(
            ({ roles }) =>
                roles.role_code === "ADMIN" &&
                roles.is_system
        );

        if (isProtectedAdmin && !access.isAdmin) {
            throw new Error(
                "ACCOUNT_PASSWORD_RESET_ADMIN_PROTECTED"
            );
        }

        /**
         * 자신의 계정 초기화 방지
         *
         * 본인 계정은 기존 내 정보 화면의
         * 비밀번호 변경 기능을 사용합니다.
         */
        if (userId === authenticatedUserId) {
            throw new Error(
                "ACCOUNT_PASSWORD_RESET_SELF"
            );
        }

        /**
         * 인증 버전 최대 범위 확인
         */
        if (target.auth_version >= 2147483647) {
            throw new Error(
                "ACCOUNT_PASSWORD_RESET_AUTH_VERSION_LIMIT"
            );
        }

        /**
         * 초기 비밀번호 생성에 필요한 사원 정보 조회
         *
         * 사원 정보 조회 이후 생년월일이 변경되지
         * 않도록 트랜잭션 내에서 행 잠금을 적용합니다.
         */
        const employees = await tx.$queryRaw<
            {
                birth_date: Date | null;
            }[]
        >`
            SELECT birth_date
            FROM employees
            WHERE employee_id = ${target.employee_id}
            FOR UPDATE
        `;

        const employee = employees[0];

        if (!employee || !employee.birth_date) {
            throw new Error(
                "ACCOUNT_PASSWORD_RESET_EMPLOYEE_INVALID"
            );
        }

        /**
         * 최초 로그인 비밀번호와 동일한 정책 적용
         *
         * 생년월일 6자리 + !@#
         */
        const birthDate = employee.birth_date
            .toISOString()
            .slice(2, 10)
            .replace(/-/g, "");

        const initialPassword = `${birthDate}!@#`;

        /**
         * 초기 비밀번호 bcrypt 해시 생성
         *
         * 평문 비밀번호는 DB 및 응답에 저장하지 않습니다.
         */
        const passwordHash = await bcrypt.hash(
            initialPassword,
            12
        );

        /**
         * 사용자 비밀번호 초기화
         *
         * - 비밀번호 해시 변경
         * - 비밀번호 강제 변경 설정
         * - 인증 버전 증가
         * - 수정자 및 수정 일시 기록
         *
         * 계정 활성 상태, 잠금 상태, 로그인 실패 횟수,
         * 마지막 로그인 일시 및 권한 정보는 유지합니다.
         */
        await tx.users.update({
            where: {
                user_id: target.user_id,
            },
            data: {
                password_hash: passwordHash,
                password_change_required: true,
                auth_version: {
                    increment: 1,
                },
                update_user: actor.employee_id,
                update_dt: new Date(),
            },
        });

        /**
         * 인증 무효화 이벤트 발행에 필요한 정보 반환
         *
         * 초기 비밀번호 및 비밀번호 해시는 반환하지 않습니다.
         */
        return {
            userId: target.user_id,
            invalidatedAuthVersion:
                target.auth_version + 1,
        };
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetUserAccounts = withServiceLogging(
    "ACCOUNT_MANAGEMENT",
    "getUserAccounts",
    getUserAccounts
);
export { tracedGetUserAccounts as getUserAccounts };

const tracedUnlockUserAccount = withServiceLogging(
    "ACCOUNT_MANAGEMENT",
    "unlockUserAccount",
    unlockUserAccount
);
export { tracedUnlockUserAccount as unlockUserAccount };

const tracedResetUserPassword = withServiceLogging(
    "ACCOUNT_MANAGEMENT",
    "resetUserPassword",
    resetUserPassword
);
export { tracedResetUserPassword as resetUserPassword };
