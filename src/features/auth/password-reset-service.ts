import {
    EMPLOYMENT_STATUS,
} from "@/features/common-codes/constants";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/database/prisma";
import {
    validatePassword,
    PASSWORD_VALIDATION_MESSAGE,
} from "@/lib/validation";
import { LOGIN_LOCK_RESET } from "@/features/auth/account-lock-policy";
import {
    getVerifiedPasswordResetSession,
} from "@/features/identity-verification/service";

import { withServiceLogging } from "@/lib/logging/service-logger";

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
async function resetPassword(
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
            // 재직 여부는 고정 영문 코드로 판단
            employee.employment_status !== EMPLOYMENT_STATUS.EMPLOYED ||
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

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedResetPassword = withServiceLogging(
    "AUTH",
    "resetPassword",
    resetPassword
);
export { tracedResetPassword as resetPassword };
