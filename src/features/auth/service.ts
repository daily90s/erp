import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { lockAdminRole } from "@/lib/db-lock";
import {
    validatePassword,
    PASSWORD_VALIDATION_MESSAGE,
} from "@/lib/validation";

import {
    getVerifiedPasswordResetSession,
} from "@/features/identity-verification/service";

/** 로그인 실패 제한 정책 (서버 기준) */
const MAX_LOGIN_FAIL_COUNT = 5;
const ADMIN_LOCK_DURATION_MINUTES = 10;

/**
 * 잠금 해제 시 공통 초기화 값
 * 마지막 로그인 실패 일시는 이력 확인을 위해 유지합니다.
 */
const LOGIN_LOCK_RESET = {
    login_fail_count: 0,
    is_locked: false,
    locked_dt: null,
    lock_expire_dt: null,
} as const;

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
export async function authenticateUser(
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
export async function authenticateInitialEmployee(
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

    // 재직 상태 확인
    if (employee.employment_status !== "재직") {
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

/**
 * 로그인 사용자 비밀번호 변경
 *
 * - 인증된 사용자 ID 및 인증 버전 검증
 * - 현재 비밀번호 입력값 검증
 * - 새로운 비밀번호 공통 유효성 검사
 * - 사용자 존재 여부 및 계정 활성 상태 확인
 * - 현재 인증 버전 일치 여부 확인
 * - 현재 비밀번호 bcrypt 검증
 * - 현재 비밀번호와 동일한 비밀번호 사용 방지
 * - 새로운 비밀번호 bcrypt 해시 생성
 * - 조건부 UPDATE를 통한 동시 변경 요청 방지
 * - 비밀번호 변경 및 인증 버전 증가
 * - 변경자 사원 ID 및 변경 일시 기록
 * - 인증 무효화 이벤트 발행에 필요한 정보 반환
 *
 * 비밀번호 해시와 인증 버전은 하나의 UPDATE 문에서
 * 동시에 변경하여 데이터의 일관성을 유지합니다.
 *
 * bcrypt 검증 및 해시 생성 과정에서는
 * 별도의 DB 트랜잭션이나 행 잠금을 사용하지 않습니다.
 *
 * Redis 인증 무효화 이벤트 발행은
 * DB 변경이 정상적으로 완료된 이후 API에서 수행합니다.
 *
 * @param userId 인증된 사용자 ID
 * @param authVersion 요청 당시 인증된 사용자의 인증 버전
 * @param currentPassword 현재 비밀번호
 * @param newPassword 새로운 비밀번호
 * @returns 변경된 사용자 ID 및 새로운 인증 버전
 */
export async function changePassword(
    userId: number,
    authVersion: number,
    currentPassword: string,
    newPassword: string
) {
    /**
     * 인증된 사용자 ID 및 인증 버전 검증
     *
     * API에서 인증된 사용자 정보를 전달받아 사용하며,
     * 서비스 호출 시에도 기본적인 유효성을 확인합니다.
     *
     * 인증 버전은 MySQL INT 컬럼 및
     * 기존 JWT 인증 버전 검증 범위와 동일하게 적용합니다.
     */
    if (
        !Number.isSafeInteger(userId) ||
        userId <= 0 ||
        !Number.isSafeInteger(authVersion) ||
        authVersion < 0 ||
        authVersion > 2147483647
    ) {
        throw new Error("PASSWORD_CHANGE_UNAUTHORIZED");
    }

    /**
     * 현재 비밀번호 입력값 검증
     *
     * 현재 비밀번호에는 신규 비밀번호 생성 정책을
     * 강제하지 않고 입력 여부 및 bcrypt 최대 입력
     * 길이만 확인합니다.
     *
     * bcrypt는 최대 72바이트까지만 처리하므로
     * 해당 범위를 초과하는 입력값은 허용하지 않습니다.
     *
     * 비밀번호는 입력한 원본 값 그대로 비교하며,
     * trim 등의 정규화 처리를 수행하지 않습니다.
     */
    if (
        typeof currentPassword !== "string" ||
        currentPassword.length === 0
    ) {
        throw new Error(
            "현재 비밀번호를 입력해 주세요."
        );
    }

    if (Buffer.byteLength(currentPassword, "utf8") > 72) {
        throw new Error(
            "현재 비밀번호가 일치하지 않습니다."
        );
    }

    /**
     * 새로운 비밀번호 유효성 검사
     *
     * 회원가입 및 사용자 등록에서 사용하는
     * 공통 비밀번호 검증 정책을 동일하게 적용합니다.
     *
     * - 8~20자
     * - 영문, 숫자, 특수문자 필수 포함
     * - 한글 및 공백 불허
     * - bcrypt 최대 입력 길이 제한
     */
    if (
        typeof newPassword !== "string" ||
        !validatePassword(newPassword) ||
        Buffer.byteLength(newPassword, "utf8") > 72
    ) {
        throw new Error(PASSWORD_VALIDATION_MESSAGE);
    }

    /**
     * 현재 사용자 인증 정보 조회
     *
     * 비밀번호 변경 및 인증 상태 확인에 필요한
     * 최소한의 컬럼만 조회합니다.
     *
     * 변경자 정보는 요청 데이터에서 전달받지 않고
     * DB에 저장된 사원 ID를 사용합니다.
     */
    const user = await prisma.users.findUnique({
        where: {
            user_id: userId,
        },
        select: {
            user_id: true,
            employee_id: true,
            password_hash: true,
            is_active: true,
            auth_version: true,
        },
    });

    /**
     * 사용자 존재 여부 및 계정 활성 상태 확인
     *
     * API 인증 이후 계정이 삭제되거나
     * 비활성화되었을 가능성을 다시 확인합니다.
     */
    if (!user || !user.is_active) {
        throw new Error("PASSWORD_CHANGE_UNAUTHORIZED");
    }

    /**
     * 현재 인증 버전 일치 여부 확인
     *
     * API 인증 이후 다른 요청에서 비밀번호 변경 또는
     * 인증 무효화가 발생했을 가능성을 확인합니다.
     *
     * 이미 무효화된 인증으로 비밀번호를
     * 변경할 수 없도록 처리합니다.
     */
    if (user.auth_version !== authVersion) {
        throw new Error("PASSWORD_CHANGE_UNAUTHORIZED");
    }

    /**
     * 현재 비밀번호 일치 여부 확인
     *
     * DB에 저장된 bcrypt 해시와
     * 사용자가 입력한 현재 비밀번호를 비교합니다.
     */
    const isCurrentPasswordValid = await bcrypt.compare(
        currentPassword,
        user.password_hash
    );

    if (!isCurrentPasswordValid) {
        throw new Error(
            "현재 비밀번호가 일치하지 않습니다."
        );
    }

    /**
     * 현재 비밀번호와 동일한 비밀번호 사용 방지
     *
     * 새로운 비밀번호가 기존 비밀번호 해시와
     * 일치하는 경우 비밀번호 변경을 허용하지 않습니다.
     *
     * bcrypt는 동일한 비밀번호라도 Salt에 따라
     * 서로 다른 해시가 생성될 수 있으므로
     * 해시 문자열을 직접 비교하지 않습니다.
     */
    const isSamePassword = await bcrypt.compare(
        newPassword,
        user.password_hash
    );

    if (isSamePassword) {
        throw new Error(
            "현재 비밀번호와 다른 비밀번호를 입력해 주세요."
        );
    }

    /**
     * 인증 버전 증가 가능 여부 확인
     *
     * MySQL signed INT 최대값을 초과하는
     * 인증 버전 증가를 방지합니다.
     *
     * 인증 버전을 임의로 초기화하면 이전 JWT가
     * 다시 유효해질 수 있으므로 초기화하지 않습니다.
     */
    if (user.auth_version >= 2147483647) {
        throw new Error(
            "PASSWORD_CHANGE_AUTH_VERSION_LIMIT"
        );
    }

    /**
     * 새로운 비밀번호 해시 생성
     *
     * 기존 회원가입 및 사용자 등록과 동일하게
     * bcrypt Salt Rounds 12를 적용합니다.
     *
     * 해시 생성은 DB UPDATE 이전에 수행하여
     * 불필요한 DB 잠금 및 트랜잭션 점유를 방지합니다.
     */
    const passwordHash = await bcrypt.hash(
        newPassword,
        12
    );

    /**
     * 비밀번호 변경 및 인증 버전 증가
     *
     * 사용자 정보 조회 및 bcrypt 처리 과정에서
     * 다른 요청에 의해 계정 상태 또는 비밀번호가
     * 변경되었을 가능성을 확인합니다.
     *
     * 다음 조건이 모두 일치하는 경우에만
     * 비밀번호 변경을 수행합니다.
     *
     * - 사용자 ID 일치
     * - 사원 ID 일치
     * - 활성 계정 상태 유지
     * - 기존 비밀번호 해시 일치
     * - 요청 당시 인증 버전 일치
     *
     * 비밀번호 해시와 인증 버전 및 감사 컬럼을
     * 하나의 UPDATE 문에서 동시에 변경합니다.
     *
     * 인증 버전은 DB의 원자적 증가 연산을 사용하여
     * 기존 값에서 1 증가시킵니다.
     */
    const updateResult = await prisma.users.updateMany({
        where: {
            user_id: userId,
            employee_id: user.employee_id,
            is_active: true,
            password_hash: user.password_hash,
            auth_version: authVersion,
        },
        data: {
            password_hash: passwordHash,

            // 비밀번호 변경 완료 시 강제 변경 상태 해제
            password_change_required: false,

            // 비밀번호 변경 성공 시 계정 잠금 및 연속 실패 횟수 초기화
            ...LOGIN_LOCK_RESET,

            auth_version: {
                increment: 1,
            },
            update_user: user.employee_id,
            update_dt: new Date(),
        },
    });

    /**
     * 비밀번호 변경 결과 확인
     *
     * 조건부 UPDATE의 변경 건수가 1이 아닌 경우
     * 사용자 정보 조회 이후 인증 정보 또는
     * 계정 상태가 변경된 것으로 판단합니다.
     *
     * 동시에 여러 비밀번호 변경 요청이 발생하더라도
     * 최초 변경에 성공한 요청만 처리합니다.
     *
     * 실패한 요청에서는 인증 무효화 이벤트를
     * 발행하지 않습니다.
     */
    if (updateResult.count !== 1) {
        throw new Error("PASSWORD_CHANGE_CONFLICT");
    }

    /**
     * 비밀번호 변경 결과 반환
     *
     * 조건부 UPDATE에서 기존 인증 버전이 일치하는
     * 경우에만 인증 버전을 1 증가시켰으므로
     * 변경된 인증 버전을 별도 DB 조회 없이 반환합니다.
     *
     * API에서는 반환된 사용자 ID 및 인증 버전을
     * 사용하여 인증 무효화 이벤트를 발행합니다.
     *
     * 비밀번호 및 비밀번호 해시는 반환하지 않습니다.
     */
    return {
        userId: user.user_id,
        authVersion: authVersion + 1,
    };
}

/**
 * 본인인증을 통한 비밀번호 재설정
 *
 * - 새 비밀번호 유효성 검증
 * - 비밀번호 찾기 전용 본인인증 세션 검증
 * - 본인인증 요청 ID 및 세션 토큰 일치 여부 확인
 * - 사용자 활성 상태 및 인증 버전 확인
 * - 기존 비밀번호 재사용 방지
 * - 본인인증 이후 사원 정보 변경 여부 확인
 * - 본인인증 세션 일회성 사용 처리
 * - 비밀번호 해시 변경
 * - 사용자 인증 버전 증가
 * - 트랜잭션 완료 전 인증 만료 여부 최종 확인
 *
 * 본인인증 세션 사용 처리와 비밀번호 변경은
 * 동일한 트랜잭션에서 처리합니다.
 *
 * 기존 로그인 세션에 대한 실시간 무효화 이벤트는
 * 트랜잭션 완료 이후 API에서 발행합니다.
 *
 * @param sessionToken 비밀번호 찾기용 본인인증 세션 토큰
 * @param identityVerificationId 화면에서 전달한 본인인증 요청 ID
 * @param newPassword 새 비밀번호
 * @returns 비밀번호 재설정 사용자 ID 및 변경된 인증 버전
 */
export async function resetPassword(
    sessionToken: string,
    identityVerificationId: string,
    newPassword: string
) {
    /**
     * 본인인증 세션 토큰 및 요청 ID 유효성 검증
     */
    if (
        typeof sessionToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(sessionToken) ||
        typeof identityVerificationId !== "string" ||
        !/^[a-f0-9]{32}$/.test(identityVerificationId)
    ) {
        throw new Error("PASSWORD_RESET_UNAUTHORIZED");
    }

    /**
     * 새 비밀번호 유효성 검증
     *
     * - 공통 비밀번호 정책 적용
     * - bcrypt 최대 입력 크기 72바이트 확인
     * - 비밀번호 원본 유지
     */
    if (
        typeof newPassword !== "string" ||
        !validatePassword(newPassword) ||
        Buffer.byteLength(newPassword, "utf8") > 72
    ) {
        throw new Error(PASSWORD_VALIDATION_MESSAGE);
    }

    /**
     * 비밀번호 찾기용 본인인증 완료 세션 조회
     *
     * - 인증 목적 확인
     * - 본인인증 요청 ID 및 세션 토큰 일치 여부 확인
     * - 인증 완료 및 만료 여부 확인
     * - 인증 세션 사용 여부 확인
     * - 사용자 인증 버전 확인
     * - 포트원 본인인증 결과 재검증
     * - 현재 사원 정보와 본인인증 정보 비교
     *
     * 외부 API 호출은 트랜잭션 외부에서 처리하여
     * DB 트랜잭션 점유 시간을 최소화합니다.
     */
    const verifiedSession =
        await getVerifiedPasswordResetSession(
            sessionToken,
            identityVerificationId
        );

    if (!verifiedSession) {
        throw new Error("PASSWORD_RESET_UNAUTHORIZED");
    }

    /**
     * 비밀번호 재설정 대상 사용자 조회
     *
     * - 본인인증 세션에서 검증된 사용자 ID 사용
     * - 클라이언트에서 전달한 사용자 ID는 사용하지 않음
     */
    const user = await prisma.users.findUnique({
        where: {
            user_id: verifiedSession.userId,
        },
        select: {
            user_id: true,
            employee_id: true,
            password_hash: true,
            is_active: true,
            auth_version: true,
        },
    });

    /**
     * 사용자 및 인증 버전 유효성 검증
     */
    if (
        !user ||
        !user.is_active ||
        user.employee_id !== verifiedSession.employeeId ||
        user.auth_version !== verifiedSession.authVersion
    ) {
        throw new Error("PASSWORD_RESET_UNAUTHORIZED");
    }

    /**
     * 기존 비밀번호 재사용 여부 확인
     *
     * - 기존 비밀번호 해시와 새 비밀번호 비교
     * - 현재 사용 중인 비밀번호와 동일한 값은 허용하지 않음
     */
    const isSamePassword = await bcrypt.compare(
        newPassword,
        user.password_hash
    );

    if (isSamePassword) {
        throw new Error(
            "현재 비밀번호와 다른 비밀번호를 입력해 주세요."
        );
    }

    /**
     * 사용자 인증 버전 최대 범위 확인
     *
     * - MySQL INT 최대값 초과 방지
     */
    if (user.auth_version >= 2147483647) {
        throw new Error(
            "PASSWORD_RESET_AUTH_VERSION_LIMIT"
        );
    }

    /**
     * 새 비밀번호 해시 생성
     *
     * - bcrypt Salt Rounds 12 적용
     * - 트랜잭션 실행 전에 해시 생성
     */
    const passwordHash = await bcrypt.hash(
        newPassword,
        12
    );

    /**
     * 비밀번호 재설정 트랜잭션
     *
     * - 본인인증 세션 사용 처리
     * - 사원 정보 최종 검증
     * - 사용자 비밀번호 변경
     * - 사용자 인증 버전 증가
     * - 인증 만료 여부 최종 확인
     *
     * 처리 과정에서 오류가 발생하면
     * 본인인증 세션 사용 처리도 함께 롤백됩니다.
     */
    return prisma.$transaction(async (tx) => {
        const now = new Date();

        /**
         * 비밀번호 찾기용 본인인증 세션 사용 처리
         *
         * - 비밀번호 찾기 전용 인증 목적 확인
         * - 본인인증 요청 ID 일치 여부 확인
         * - 인증 세션 토큰 해시 일치 여부 확인
         * - 본인인증 대상 사원 일치 여부 확인
         * - 본인인증 요청 당시 인증 버전 확인
         * - 본인인증 완료 상태 확인
         * - 만료 및 사용 여부 재확인
         * - 중복 비밀번호 재설정 요청 방지
         */
        const verificationResult =
            await tx.identity_verifications.updateMany({
                where: {
                    verification_id:
                    verifiedSession.verificationId,
                    identity_verification_id:
                    verifiedSession.identityVerificationId,
                    session_token_hash:
                    verifiedSession.sessionTokenHash,
                    verification_purpose: "PASSWORD_RESET",
                    employee_id: user.employee_id,
                    auth_version: user.auth_version,
                    verification_status: "VERIFIED",
                    verified_dt: {
                        not: null,
                    },
                    used_dt: null,
                    expire_dt: {
                        gt: now,
                    },
                },
                data: {
                    verification_status: "USED",
                    used_dt: now,
                    update_user: user.employee_id,
                    update_dt: now,
                },
            });

        /**
         * 본인인증 세션 사용 처리 결과 확인
         *
         * - 이미 사용된 인증 세션
         * - 만료된 인증 세션
         * - 인증 정보가 변경된 세션
         *
         * 위 조건에 해당하면 비밀번호 재설정을 중단합니다.
         */
        if (verificationResult.count !== 1) {
            throw new Error(
                "PASSWORD_RESET_UNAUTHORIZED"
            );
        }

        /**
         * 본인인증 대상 사원 행 잠금
         *
         * - SELECT FOR UPDATE를 사용하여 사원 행 잠금
         * - 사원 정보 최종 검증 이후 변경 방지
         * - 트랜잭션 완료까지 잠금 유지
         *
         * 개인정보는 필요한 항목만 조회합니다.
         */
        const employees = await tx.$queryRaw<
            {
                employee_name: string;
                birth_date: Date | null;
                mobile_phone: string | null;
                employment_status: string;
                registered_yn: string;
            }[]
        >`
            SELECT
                employee_name,
                birth_date,
                mobile_phone,
                employment_status,
                registered_yn
            FROM employees
            WHERE employee_id = ${user.employee_id}
                FOR UPDATE
        `;

        const employee = employees[0];

        /**
         * 현재 사원 상태 및 필수 본인인증 정보 확인
         */
        if (
            !employee ||
            employee.employment_status !== "재직" ||
            employee.registered_yn !== "Y" ||
            !employee.birth_date ||
            !employee.mobile_phone
        ) {
            throw new Error(
                "PASSWORD_RESET_UNAUTHORIZED"
            );
        }

        /**
         * 휴대전화 번호 비교를 위한 정규화
         *
         * - 숫자가 아닌 문자 제거
         * - 국가번호 82를 국내 휴대전화 번호 형식으로 변환
         * - DB에 저장된 원본 번호는 변경하지 않음
         */
        const normalizedPhone =
            employee.mobile_phone.replace(/\D/g, "");

        const mobilePhone =
            normalizedPhone.startsWith("8210")
                ? "0" + normalizedPhone.slice(2)
                : normalizedPhone;

        /**
         * 본인인증 정보 최종 비교
         *
         * - 성명
         * - 생년월일
         * - 휴대전화 번호
         *
         * 본인인증 이후 사원 정보가 변경된 경우
         * 비밀번호 재설정을 허용하지 않습니다.
         */
        if (
            employee.employee_name !==
            verifiedSession.employeeName ||
            employee.birth_date
                .toISOString()
                .slice(0, 10) !==
            verifiedSession.birthDate ||
            mobilePhone !== verifiedSession.mobilePhone
        ) {
            throw new Error(
                "PASSWORD_RESET_UNAUTHORIZED"
            );
        }

        /**
         * 비밀번호 변경 직전 인증 세션 만료 여부 재확인
         *
         * - 트랜잭션 및 행 잠금 대기 시간 고려
         */
        const updateDt = new Date();

        if (
            verifiedSession.expireDt.getTime() <=
            updateDt.getTime()
        ) {
            throw new Error(
                "PASSWORD_RESET_UNAUTHORIZED"
            );
        }

        /**
         * 사용자 비밀번호 및 인증 버전 변경
         *
         * - 활성 사용자만 변경 허용
         * - 본인인증 대상 사원 일치 여부 확인
         * - 기존 비밀번호 해시 일치 여부 확인
         * - 인증 버전 일치 여부 확인
         * - 인증 버전 원자적 증가
         *
         * 본인인증 이후 다른 비밀번호 변경 요청이
         * 먼저 처리된 경우 현재 요청은 실패합니다.
         */
        const updateResult =
            await tx.users.updateMany({
                where: {
                    user_id: user.user_id,
                    employee_id: user.employee_id,
                    is_active: true,
                    password_hash: user.password_hash,
                    auth_version: user.auth_version,
                },
                data: {
                    password_hash: passwordHash,

                    // 본인인증 비밀번호 재설정 완료 시 강제 변경 상태 해제
                    password_change_required: false,

                    // 비밀번호 변경 성공 시 계정 잠금 및 연속 실패 횟수 초기화
                    ...LOGIN_LOCK_RESET,

                    auth_version: {
                        increment: 1,
                    },
                    update_user: user.employee_id,
                    update_dt: updateDt,
                },
            });

        /**
         * 비밀번호 변경 결과 확인
         *
         * - 사용자 상태 변경
         * - 인증 버전 변경
         * - 동시 비밀번호 변경 요청
         *
         * 변경 조건이 일치하지 않으면
         * 본인인증 세션 사용 처리도 롤백됩니다.
         */
        if (updateResult.count !== 1) {
            throw new Error(
                "PASSWORD_RESET_CONFLICT"
            );
        }

        /**
         * 트랜잭션 완료 전 인증 세션 만료 여부 최종 확인
         *
         * 사용자 UPDATE 과정에서도 다른 트랜잭션에 의한
         * 행 잠금 대기가 발생할 수 있습니다.
         *
         * UPDATE 완료 이후 인증 만료 여부를 다시 확인하며,
         * 만료된 경우 비밀번호 변경 및 인증 버전 증가,
         * 본인인증 세션 사용 처리를 모두 롤백합니다.
         */
        if (
            verifiedSession.expireDt.getTime() <=
            Date.now()
        ) {
            throw new Error(
                "PASSWORD_RESET_UNAUTHORIZED"
            );
        }

        /**
         * 비밀번호 재설정 결과 반환
         *
         * - 트랜잭션 완료 이후 API에서
         *   인증 무효화 이벤트 발행에 사용
         * - 비밀번호 및 비밀번호 해시는 반환하지 않음
         */
        return {
            userId: user.user_id,
            authVersion: user.auth_version + 1,
        };
    });
}