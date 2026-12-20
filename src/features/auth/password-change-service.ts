import bcrypt from "bcryptjs";
import { prisma } from "@/lib/database/prisma";
import {
    validatePassword,
    PASSWORD_VALIDATION_MESSAGE,
} from "@/lib/validation";
import { LOGIN_LOCK_RESET } from "@/features/auth/account-lock-policy";

import { withServiceLogging } from "@/lib/logging/service-logger";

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
async function changePassword(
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

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedChangePassword = withServiceLogging(
    "AUTH",
    "changePassword",
    changePassword
);
export { tracedChangePassword as changePassword };
