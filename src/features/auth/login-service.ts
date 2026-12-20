import {
    EMPLOYMENT_STATUS,
} from "@/features/common-codes/constants";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";
import {
    MAX_LOGIN_FAIL_COUNT,
    ADMIN_LOCK_DURATION_MINUTES,
    LOGIN_LOCK_RESET,
} from "@/features/auth/account-lock-policy";

import { withServiceLogging } from "@/lib/logging/service-logger";

/** 등록 사용자 인증 결과 (최초 로그인 분기 및 JWT 발급에 사용) */
export type UserAuthenticationResult =
    | { status: "USER_NOT_FOUND" }
    | { status: "INVALID_CREDENTIALS" }
    | { status: "ACCOUNT_LOCKED" }
    | { status: "ACCOUNT_TEMPORARILY_LOCKED" }
    | {
        status: "SUCCESS";
        user: {
            userId: number;
            employeeId: number;
            loginId: string;
            authVersion: number;
            passwordChangeRequired: boolean;
        };
    };

/**
 * 사용자 로그인 인증
 *
 * - 등록 사용자 미존재와 인증 실패를 구분합니다.
 * - bcrypt 검증은 트랜잭션 외부에서 수행합니다.
 * - 사용자 행 잠금 이후 최신 상태 및 인증 정보를 재검증합니다.
 * - 일반 사용자 5회 실패 시 영구 잠금, ADMIN은 10분 제한합니다.
 * - 일시적 잠금은 만료 이후 요청 시 초기화합니다.
 * - 잠금 자체로 인증 버전을 변경하지 않습니다.
 *
 * @param loginId 로그인 아이디
 * @param password 입력한 비밀번호
 * @returns 등록 사용자 인증 결과
 */
async function authenticateUser(
    loginId: string,
    password: string
): Promise<UserAuthenticationResult> {
    const snapshot = await prisma.users.findUnique({
        where: { login_id: loginId },
        select: {
            user_id: true,
            employee_id: true,
            login_id: true,
            password_hash: true,
            is_active: true,
            auth_version: true,
            login_fail_count: true,
            is_locked: true,
            lock_expire_dt: true,
        },
    });

    // 등록된 계정이 없는 경우에만 최초 로그인 인증으로 분기합니다.
    if (!snapshot) {
        return { status: "USER_NOT_FOUND" };
    }

    if (!snapshot.is_active) {
        return { status: "INVALID_CREDENTIALS" };
    }

    // 아직 유효한 잠금은 실패 횟수 및 만료 일시를 변경하지 않습니다.
    if (snapshot.is_locked) {
        if (snapshot.lock_expire_dt === null) {
            return { status: "ACCOUNT_LOCKED" };
        }
        if (snapshot.lock_expire_dt.getTime() > Date.now()) {
            return { status: "ACCOUNT_TEMPORARILY_LOCKED" };
        }
    }

    // bcrypt의 72바이트 초과 입력에 대한 잘림 인증을 방지합니다.
    const isPasswordValid =
        Buffer.byteLength(password, "utf8") <= 72 &&
        await bcrypt.compare(password, snapshot.password_hash);

    /**
     * ADMIN 역할 잠금은 잠금 유형 결정이 필요한 경우에만 획득합니다.
     * 기존 권한 변경 서비스와 동일하게 ADMIN 역할 → 사용자 행 순서로
     * 잠금을 획득하여 잠금 순서 역전 가능성을 줄입니다.
     * 최초 조회 이후 실패 횟수가 증가했다면 트랜잭션을 종료하고
     * ADMIN 역할 잠금을 먼저 획득하여 다시 처리합니다.
     */
    let needsAdminRoleLock = !isPasswordValid &&
        !snapshot.is_locked &&
        snapshot.login_fail_count >= MAX_LOGIN_FAIL_COUNT - 1;

    for (;;) {
        const result = await prisma.$transaction(async (tx): Promise<
            UserAuthenticationResult | { status: "RETRY_WITH_ADMIN_LOCK" }
        > => {
            if (needsAdminRoleLock) {
                await lockAdminRole(tx);
            }

            // 동일 사용자에 대한 로그인 및 상태 변경 요청을 직렬화합니다.
            const rows = await tx.$queryRaw<{ user_id: number }[]>`
                SELECT user_id FROM users
                WHERE user_id = ${snapshot.user_id}
                FOR UPDATE
            `;

            if (rows.length !== 1) {
                return { status: "INVALID_CREDENTIALS" };
            }

            const user = await tx.users.findUnique({
                where: { user_id: snapshot.user_id },
                select: {
                    user_id: true,
                    employee_id: true,
                    login_id: true,
                    password_hash: true,
                    is_active: true,
                    auth_version: true,
                    password_change_required: true,
                    login_fail_count: true,
                    is_locked: true,
                    lock_expire_dt: true,
                },
            });

            // 비밀번호 검증 이후 변경된 인증 정보에는 결과를 반영하지 않습니다.
            if (!user || !user.is_active ||
                user.employee_id !== snapshot.employee_id ||
                user.login_id !== snapshot.login_id ||
                user.password_hash !== snapshot.password_hash ||
                user.auth_version !== snapshot.auth_version) {
                return { status: "INVALID_CREDENTIALS" };
            }

            // 행 잠금 대기 이후의 시각을 기준으로 만료 여부를 확인합니다.
            const now = new Date();
            if (user.is_locked) {
                if (user.lock_expire_dt === null) {
                    return { status: "ACCOUNT_LOCKED" };
                }
                if (user.lock_expire_dt.getTime() > now.getTime()) {
                    return { status: "ACCOUNT_TEMPORARILY_LOCKED" };
                }
            }

            // 만료된 일시적 잠금은 실패 횟수 0회부터 다시 시작합니다.
            const currentFailCount = user.is_locked ? 0 : user.login_fail_count;

            if (isPasswordValid) {
                await tx.users.update({
                    where: { user_id: user.user_id },
                    data: {
                        ...LOGIN_LOCK_RESET,
                        // 강제 비밀번호 변경용 인증은 정상 로그인으로 기록하지 않습니다.
                        ...(user.password_change_required ? {} : { last_login_dt: now }),
                    },
                });

                // 비밀번호 해시는 반환하지 않습니다.
                return {
                    status: "SUCCESS",
                    user: {
                        userId: user.user_id,
                        employeeId: user.employee_id,
                        loginId: user.login_id,
                        authVersion: user.auth_version,
                        passwordChangeRequired: user.password_change_required,
                    },
                };
            }

            const nextFailCount = Math.min(currentFailCount + 1, MAX_LOGIN_FAIL_COUNT);
            const shouldLock = nextFailCount >= MAX_LOGIN_FAIL_COUNT;

            if (shouldLock && !needsAdminRoleLock) {
                // 변경 없이 트랜잭션 종료 후 올바른 순서로 잠금을 다시 획득합니다.
                return { status: "RETRY_WITH_ADMIN_LOCK" };
            }

            // 실제 활성 시스템 ADMIN 직접 부여 여부만 확인합니다.
            const isAdmin = shouldLock && (await tx.user_roles.count({
                where: {
                    user_id: user.user_id,
                    roles: { role_code: "ADMIN", is_system: true, use_yn: "Y" },
                },
            })) > 0;

            const lockExpireDt = shouldLock && isAdmin
                ? new Date(now.getTime() + ADMIN_LOCK_DURATION_MINUTES * 60_000)
                : null;

            // 실패 횟수와 잠금 상태를 하나의 UPDATE에서 함께 반영합니다.
            await tx.users.update({
                where: { user_id: user.user_id },
                data: {
                    login_fail_count: nextFailCount,
                    last_login_fail_dt: now,
                    is_locked: shouldLock,
                    locked_dt: shouldLock ? now : null,
                    lock_expire_dt: lockExpireDt,
                },
            });

            if (!shouldLock) {
                return { status: "INVALID_CREDENTIALS" };
            }
            return { status: isAdmin ? "ACCOUNT_TEMPORARILY_LOCKED" : "ACCOUNT_LOCKED" };
        });

        if (result.status !== "RETRY_WITH_ADMIN_LOCK") {
            return result;
        }
        needsAdminRoleLock = true;
    }
}

/**
 * 최초 로그인 사원 인증
 *
 * - 사번으로 사원 정보 조회
 * - 재직 상태 확인
 * - 회원가입 여부 확인
 * - 기존 사용자 계정 존재 여부 확인
 * - 생년월일 6자리 + !@# 초기 비밀번호 검증
 *
 * @param employeeNumber 사번
 * @param password 입력한 초기 비밀번호
 * @returns 인증된 사원 정보 또는 null
 */
async function authenticateInitialEmployee(
    employeeNumber: string,
    password: string
) {
    // 사번으로 사원 정보 조회
    const employee = await prisma.employees.findUnique({
        where: {
            employee_number: employeeNumber,
        },
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            birth_date: true,
            employment_status: true,
            registered_yn: true,
            users: {
                select: {
                    user_id: true,
                },
            },
        },
    });

    // 사원 존재 여부 확인
    if (!employee) {
        return null;
    }

    // 재직 상태 확인 (화면 표시 명칭이 아닌 영문 코드 기준)
    if (employee.employment_status !== EMPLOYMENT_STATUS.EMPLOYED) {
        return null;
    }

    // 회원가입 여부 확인
    if (employee.registered_yn !== "N") {
        return null;
    }

    // 기존 사용자 계정 존재 여부 확인
    if (employee.users !== null) {
        return null;
    }

    // 생년월일 등록 여부 확인
    if (!employee.birth_date) {
        return null;
    }

    // 생년월일을 YYMMDD 형식으로 변환
    const birthDate = employee.birth_date
        .toISOString()
        .slice(2, 10)
        .replace(/-/g, "");

    // 초기 비밀번호 생성
    const initialPassword = `${birthDate}!@#`;

    // 초기 비밀번호 일치 여부 확인
    if (password !== initialPassword) {
        return null;
    }

    // 최초 로그인 인증 사원 정보 반환
    return {
        employeeId: employee.employee_id,
        employeeNumber: employee.employee_number,
        employeeName: employee.employee_name,
    };
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedAuthenticateUser = withServiceLogging(
    "AUTH",
    "authenticateUser",
    authenticateUser
);
export { tracedAuthenticateUser as authenticateUser };

const tracedAuthenticateInitialEmployee = withServiceLogging(
    "AUTH",
    "authenticateInitialEmployee",
    authenticateInitialEmployee
);
export { tracedAuthenticateInitialEmployee as authenticateInitialEmployee };
