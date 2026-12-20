import {
    EMPLOYMENT_STATUS,
} from "@/features/common-codes/constants";
import { randomBytes, createHash } from "node:crypto";
import { prisma } from "@/lib/database/prisma";
import {
    normalizeLoginId,
    validateLoginId,
    LOGIN_ID_VALIDATION_MESSAGE,
} from "@/lib/validation";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 본인인증 세션 유효시간 (10분)
 */
const IDENTITY_VERIFICATION_EXPIRATION_MS = 10 * 60 * 1000;

/**
 * 본인인증 목적
 *
 * - REGISTER: 회원가입
 * - PASSWORD_RESET: 비밀번호 재설정
 */
const VERIFICATION_PURPOSE = {
    REGISTER: "REGISTER",
    PASSWORD_RESET: "PASSWORD_RESET",
} as const;

type VerificationPurpose =
    typeof VERIFICATION_PURPOSE[keyof typeof VERIFICATION_PURPOSE];

/**
 * 비밀번호 찾기 공통 인증 실패 메시지
 *
 * - 사용자 계정 존재 여부 노출 방지
 * - 비활성 계정 여부 노출 방지
 * - 사원 정보 불일치 여부 노출 방지
 */
const PASSWORD_RESET_VERIFICATION_MESSAGE =
    "비밀번호 찾기 인증 정보를 확인할 수 없습니다.";

/**
 * 포트원 본인인증 응답 타입
 */
interface PortOneIdentityVerification {
    id: string;
    status: "READY" | "VERIFIED" | "FAILED";
    verifiedAt?: string;
    verifiedCustomer?: {
        name: string;
        birthDate?: string;
        phoneNumber?: string;
    };
}

/**
 * 본인인증 대상 사원 정보
 *
 * - 회원가입 및 비밀번호 찾기 공통 검증에 사용
 */
interface IdentityEmployee {
    employee_name: string;
    birth_date: Date | null;
    mobile_phone: string | null;
}

/**
 * 본인인증 세션 토큰 해시 생성
 *
 * - SHA-256 알고리즘 사용
 * - 세션 토큰 원본은 DB에 저장하지 않음
 */
function hashSessionToken(sessionToken: string): string {
    return createHash("sha256")
        .update(sessionToken)
        .digest("hex");
}

/**
 * 휴대전화 번호 정규화
 *
 * - 하이픈, 공백 등 숫자가 아닌 문자 제거
 * - 국가번호 82를 국내 휴대전화 번호 형식으로 변환
 */
function normalizePhoneNumber(phoneNumber: string): string {
    const normalized = phoneNumber.replace(/\D/g, "");

    if (normalized.startsWith("8210")) {
        return "0" + normalized.slice(2);
    }

    return normalized;
}

/**
 * 본인인증 세션 생성
 *
 * - 회원가입 및 비밀번호 찾기 공통 사용
 * - 본인인증 목적 구분
 * - 본인인증 요청 ID 및 세션 토큰 생성
 * - 세션 토큰 해시 저장
 * - 인증 만료 일시 설정
 *
 * @param purpose 본인인증 목적
 * @param employeeId 본인인증 대상 사원 ID
 * @param authVersion 본인인증 요청 당시 인증 버전
 */
async function createVerificationSession(
    purpose: VerificationPurpose,
    employeeId: number | null,
    authVersion: number | null
) {
    /**
     * 본인인증 요청 ID 생성
     *
     * - 16바이트 난수
     * - 32자리 16진수 문자열
     */
    const identityVerificationId =
        randomBytes(16).toString("hex");

    /**
     * 본인인증 세션 토큰 생성
     *
     * - 32바이트 난수
     * - 64자리 16진수 문자열
     */
    const sessionToken =
        randomBytes(32).toString("hex");

    const sessionTokenHash =
        hashSessionToken(sessionToken);

    // 본인인증 세션 만료 일시 설정
    const expireDt = new Date(
        Date.now() + IDENTITY_VERIFICATION_EXPIRATION_MS
    );

    /**
     * 본인인증 요청 정보 저장
     *
     * - 회원가입: auth_version은 NULL
     * - 비밀번호 찾기: 요청 당시 인증 버전 저장
     * - 존재하지 않는 비밀번호 찾기 대상은
     *   사원 ID 및 인증 버전을 NULL로 저장
     */
    await prisma.identity_verifications.create({
        data: {
            identity_verification_id: identityVerificationId,
            session_token_hash: sessionTokenHash,
            verification_purpose: purpose,
            employee_id: employeeId,
            auth_version: authVersion,
            verification_status: "READY",
            expire_dt: expireDt,
        },
    });

    return {
        identityVerificationId,
        sessionToken,
        expireDt,
    };
}

/**
 * 최초 로그인 사원의 회원가입 가능 여부 검증
 *
 * - 사원 존재 여부 확인
 * - 재직 상태 확인
 * - 회원가입 여부 확인
 * - 기존 사용자 계정 존재 여부 확인
 *
 * @param employeeId 최초 로그인 사원 ID
 */
async function validateRegistrationEmployee(
    employeeId: number
) {
    if (
        !Number.isSafeInteger(employeeId) ||
        employeeId <= 0
    ) {
        throw new Error("유효하지 않은 사원 정보입니다.");
    }

    const employee = await prisma.employees.findUnique({
        where: {
            employee_id: employeeId,
        },
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            birth_date: true,
            mobile_phone: true,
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
        throw new Error("사원 정보를 확인할 수 없습니다.");
    }

    // 재직 상태 확인 (화면 표시 명칭이 아닌 영문 코드 기준)
    if (employee.employment_status !== EMPLOYMENT_STATUS.EMPLOYED) {
        throw new Error(
            "회원가입이 가능한 재직 상태가 아닙니다."
        );
    }

    // 기존 회원가입 여부 및 계정 존재 여부 확인
    if (
        employee.registered_yn !== "N" ||
        employee.users !== null
    ) {
        throw new Error(
            "이미 회원가입이 완료된 사원입니다."
        );
    }

    return employee;
}

/**
 * 회원가입용 본인인증 요청 및 세션 생성
 *
 * - 최초 로그인 사원의 회원가입 가능 여부 검증
 * - 회원가입 전용 인증 목적 설정
 * - 인증 버전은 NULL로 저장
 *
 * @param employeeId 최초 로그인 사원 ID
 */
async function createIdentityVerification(
    employeeId: number
) {
    const employee = await validateRegistrationEmployee(
        employeeId
    );

    return createVerificationSession(
        VERIFICATION_PURPOSE.REGISTER,
        employee.employee_id,
        null
    );
}

/**
 * 포트원 본인인증 결과 조회 및 검증
 *
 * - 본인인증 ID를 기준으로 포트원 REST API 호출
 * - 서버 환경변수의 API Secret 사용
 * - 본인인증 성공 여부 확인
 * - 인증된 성명, 생년월일, 휴대전화 번호 반환
 */
async function verifyIdentity(
    identityVerificationId: string
) {
    const apiSecret = process.env.PORTONE_API_SECRET;

    // API Secret 설정 확인
    if (!apiSecret) {
        throw new Error(
            "포트원 API Secret이 설정되지 않았습니다."
        );
    }

    // 본인인증 ID 유효성 검증
    if (!/^[a-zA-Z0-9]{1,40}$/.test(identityVerificationId)) {
        throw new Error(
            "유효하지 않은 본인인증 ID입니다."
        );
    }

    /**
     * 포트원 본인인증 단건 조회 API 호출
     *
     * - 응답 캐싱 방지
     * - 외부 API 요청 제한시간 10초
     */
    const response = await fetch(
        `https://api.portone.io/identity-verifications/${encodeURIComponent(identityVerificationId)}`,
        {
            method: "GET",
            headers: {
                Authorization: `PortOne ${apiSecret}`,
                "Content-Type": "application/json",
            },
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
        }
    );

    // 외부 API 응답 검증
    if (!response.ok) {
        throw new Error(
            `본인인증 결과 조회에 실패했습니다. (${response.status})`
        );
    }

    const result: PortOneIdentityVerification =
        await response.json();

    /**
     * 본인인증 ID 일치 여부 및 완료 상태 검증
     */
    if (
        result.id !== identityVerificationId ||
        result.status !== "VERIFIED"
    ) {
        throw new Error(
            "본인인증이 완료되지 않았습니다."
        );
    }

    const customer = result.verifiedCustomer;

    /**
     * 필수 본인인증 정보 및 데이터 타입 확인
     */
    if (
        !customer ||
        typeof customer.name !== "string" ||
        !customer.name ||
        typeof customer.birthDate !== "string" ||
        !customer.birthDate ||
        typeof customer.phoneNumber !== "string" ||
        !customer.phoneNumber ||
        typeof result.verifiedAt !== "string" ||
        !result.verifiedAt
    ) {
        throw new Error(
            "필수 본인인증 정보가 누락되었습니다."
        );
    }

    // 본인인증 검증에 필요한 정보만 반환
    return {
        identityVerificationId: result.id,
        name: customer.name,
        birthDate: customer.birthDate,
        phoneNumber: customer.phoneNumber,
        verifiedAt: result.verifiedAt,
    };
}

/**
 * 본인인증 결과 타입
 */
type VerifiedIdentity =
    Awaited<ReturnType<typeof verifyIdentity>>;

/**
 * 본인인증 완료 일시 검증
 *
 * - 유효한 날짜인지 확인
 * - 본인인증 세션 생성 이후 인증 여부 확인
 * - 미래 시각에 대한 허용 오차 5초 적용
 * - 본인인증 세션 만료 이전 인증 여부 확인
 */
function validateVerifiedDate(
    identity: VerifiedIdentity,
    createDt: Date,
    expireDt: Date
): Date {
    const verifiedDt = new Date(identity.verifiedAt);

    if (
        Number.isNaN(verifiedDt.getTime()) ||
        verifiedDt.getTime() < createDt.getTime() ||
        verifiedDt.getTime() > Date.now() + 5000 ||
        verifiedDt.getTime() >= expireDt.getTime()
    ) {
        throw new Error(
            "유효하지 않은 본인인증 완료 일시입니다."
        );
    }

    return verifiedDt;
}

/**
 * 본인인증 정보와 사원 정보 일치 여부 검증
 *
 * - 생년월일 형식 및 실제 날짜 검증
 * - 휴대전화 번호 정규화 및 형식 검증
 * - 성명 비교
 * - 생년월일 비교
 * - 휴대전화 번호 비교
 */
function matchesEmployeeIdentity(
    employee: IdentityEmployee,
    identity: VerifiedIdentity
): boolean {
    // 생년월일 형식 확인
    if (!/^\d{4}-\d{2}-\d{2}$/.test(identity.birthDate)) {
        return false;
    }

    const birthDate = new Date(
        `${identity.birthDate}T00:00:00.000Z`
    );

    // 실제 존재하는 날짜인지 확인
    if (
        Number.isNaN(birthDate.getTime()) ||
        birthDate.toISOString().slice(0, 10) !==
        identity.birthDate
    ) {
        return false;
    }

    // 인증된 휴대전화 번호 정규화
    const phoneNumber = normalizePhoneNumber(
        identity.phoneNumber
    );

    if (!/^010\d{8}$/.test(phoneNumber)) {
        return false;
    }

    // 사원 정보와 본인인증 정보 비교
    return (
        employee.employee_name === identity.name &&
        employee.birth_date !== null &&
        employee.birth_date.toISOString().slice(0, 10) ===
        identity.birthDate &&
        employee.mobile_phone !== null &&
        normalizePhoneNumber(employee.mobile_phone) ===
        phoneNumber
    );
}

/**
 * 만료된 본인인증 세션 상태 갱신
 *
 * - READY 또는 VERIFIED 상태만 변경
 * - 이미 사용된 인증 세션은 변경하지 않음
 * - 인증 목적이 일치하는 경우에만 변경
 */
async function expireVerificationSession(
    verificationId: number,
    purpose: VerificationPurpose
) {
    const now = new Date();

    await prisma.identity_verifications.updateMany({
        where: {
            verification_id: verificationId,
            verification_purpose: purpose,
            verification_status: {
                in: ["READY", "VERIFIED"],
            },
            used_dt: null,
            expire_dt: {
                lte: now,
            },
        },
        data: {
            verification_status: "EXPIRED",
            update_dt: now,
        },
    });
}

/**
 * 회원가입용 본인인증 세션 및 사원 정보 검증
 *
 * - 회원가입 전용 인증 목적 확인
 * - 최초 로그인 사원 ID 일치 여부 확인
 * - 인증 만료 및 사용 여부 확인
 * - 포트원 본인인증 결과 조회
 * - 본인인증 정보와 사원 정보 비교
 * - 본인인증 상태 갱신
 */
async function validateIdentityVerification(
    identityVerificationId: string,
    sessionToken: string,
    employeeId: number
) {
    /**
     * 본인인증 요청 ID 및 세션 토큰 유효성 검증
     */
    if (
        !/^[a-f0-9]{32}$/.test(identityVerificationId) ||
        !/^[a-f0-9]{64}$/.test(sessionToken) ||
        !Number.isSafeInteger(employeeId) ||
        employeeId <= 0
    ) {
        throw new Error(
            "유효하지 않은 본인인증 요청입니다."
        );
    }

    const sessionTokenHash =
        hashSessionToken(sessionToken);

    // 본인인증 세션 조회
    const verification =
        await prisma.identity_verifications.findUnique({
            where: {
                session_token_hash: sessionTokenHash,
            },
        });

    /**
     * 회원가입 전용 본인인증 세션 검증
     *
     * - 비밀번호 찾기용 인증 세션 사용 방지
     */
    if (
        !verification ||
        verification.verification_purpose !==
        VERIFICATION_PURPOSE.REGISTER ||
        verification.auth_version !== null ||
        verification.identity_verification_id !==
        identityVerificationId ||
        verification.employee_id !== employeeId
    ) {
        throw new Error(
            "유효하지 않은 본인인증 세션입니다."
        );
    }

    // 인증 만료 여부 확인
    if (verification.expire_dt.getTime() <= Date.now()) {
        await expireVerificationSession(
            verification.verification_id,
            VERIFICATION_PURPOSE.REGISTER
        );

        throw new Error(
            "본인인증 유효시간이 만료되었습니다."
        );
    }

    // 인증 상태 및 사용 여부 확인
    if (
        verification.verification_status !== "READY" ||
        verification.used_dt !== null
    ) {
        throw new Error(
            "처리할 수 없는 본인인증 요청입니다."
        );
    }

    // 최초 로그인 사원의 회원가입 가능 여부 검증
    const employee = await validateRegistrationEmployee(
        employeeId
    );

    // 포트원 본인인증 결과 조회
    const identity = await verifyIdentity(
        identityVerificationId
    );

    // 본인인증 완료 일시 검증
    const verifiedDt = validateVerifiedDate(
        identity,
        verification.create_dt,
        verification.expire_dt
    );

    // 최초 로그인 사원과 본인인증 정보 비교
    if (!matchesEmployeeIdentity(employee, identity)) {
        throw new Error(
            "최초 로그인 사원 정보와 본인인증 정보가 일치하지 않습니다."
        );
    }

    /**
     * 본인인증 상태 갱신
     *
     * - 회원가입 전용 인증 세션만 갱신
     * - 만료되지 않은 READY 상태에서만 갱신
     * - 중복 요청에 의한 인증 상태 변경 방지
     */
    const now = new Date();

    const updateResult =
        await prisma.identity_verifications.updateMany({
            where: {
                verification_id: verification.verification_id,
                session_token_hash: sessionTokenHash,
                verification_purpose:
                VERIFICATION_PURPOSE.REGISTER,
                employee_id: employeeId,
                auth_version: null,
                verification_status: "READY",
                used_dt: null,
                expire_dt: {
                    gt: now,
                },
            },
            data: {
                verification_status: "VERIFIED",
                verified_dt: verifiedDt,
                update_dt: now,
            },
        });

    if (updateResult.count !== 1) {
        throw new Error(
            "본인인증 상태를 갱신할 수 없습니다."
        );
    }

    return {
        employeeId: employee.employee_id,
        employeeName: employee.employee_name,
        identityVerificationId,
        expireDt: verification.expire_dt,
    };
}

/**
 * 회원가입을 위한 본인인증 완료 세션 조회 및 검증
 *
 * - 회원가입 전용 인증 목적 확인
 * - 최초 로그인 사원 ID 일치 여부 확인
 * - 본인인증 완료 상태 확인
 * - 인증 만료 및 사용 여부 확인
 * - 본인인증 이후 사원 정보 변경 여부 확인
 * - 회원가입 화면에 필요한 사원 정보 반환
 */
async function getVerifiedIdentitySession(
    sessionToken: string,
    employeeId: number
) {
    // 세션 토큰 및 사원 ID 유효성 검증
    if (
        !/^[a-f0-9]{64}$/.test(sessionToken) ||
        !Number.isSafeInteger(employeeId) ||
        employeeId <= 0
    ) {
        return null;
    }

    const sessionTokenHash =
        hashSessionToken(sessionToken);

    // 본인인증 완료 세션 조회
    const verification =
        await prisma.identity_verifications.findUnique({
            where: {
                session_token_hash: sessionTokenHash,
            },
        });

    // 회원가입 전용 본인인증 세션 유효성 검증
    if (
        !verification ||
        verification.verification_purpose !==
        VERIFICATION_PURPOSE.REGISTER ||
        verification.auth_version !== null ||
        verification.employee_id !== employeeId ||
        verification.verification_status !== "VERIFIED" ||
        verification.verified_dt === null ||
        verification.used_dt !== null ||
        verification.expire_dt.getTime() <= Date.now()
    ) {
        return null;
    }

    /**
     * 최초 로그인 사원의 재직 상태 및 기본정보 조회
     */
    const employee = await prisma.employees.findUnique({
        where: {
            employee_id: employeeId,
        },
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            birth_date: true,
            mobile_phone: true,
            employment_status: true,
            registered_yn: true,
            departments: {
                select: {
                    department_name: true,
                },
            },
            users: {
                select: {
                    user_id: true,
                },
            },
        },
    });

    // 사원의 재직 상태 및 회원가입 여부 확인
    if (
        !employee ||
        // 재직 여부는 고정 영문 코드로 판단
        employee.employment_status !== EMPLOYMENT_STATUS.EMPLOYED ||
        employee.registered_yn !== "N" ||
        employee.users !== null
    ) {
        return null;
    }

    // 본인인증 필수 사원 정보 확인
    if (
        !employee.birth_date ||
        !employee.mobile_phone
    ) {
        return null;
    }

    // 생년월일 및 휴대전화 번호 정규화
    const birthDate = employee.birth_date
        .toISOString()
        .slice(0, 10);

    const mobilePhone = normalizePhoneNumber(
        employee.mobile_phone
    );

    if (!/^010\d{8}$/.test(mobilePhone)) {
        return null;
    }

    /**
     * 기존 포트원 본인인증 결과 재조회
     *
     * - 새로운 본인인증 요청을 생성하지 않음
     * - 본인인증 이후 사원 정보 변경 여부 재검증
     */
    const identity = await verifyIdentity(
        verification.identity_verification_id
    );

    if (!matchesEmployeeIdentity(employee, identity)) {
        return null;
    }

    // 외부 API 조회 이후 세션 만료 여부 재확인
    if (verification.expire_dt.getTime() <= Date.now()) {
        return null;
    }

    return {
        verificationId: verification.verification_id,
        identityVerificationId:
        verification.identity_verification_id,
        employeeId: employee.employee_id,
        employeeNumber: employee.employee_number,
        employeeName: employee.employee_name,
        birthDate,
        departmentName:
        employee.departments.department_name,
        mobilePhone,
        expireDt: verification.expire_dt,
    };
}

/**
 * 비밀번호 찾기 대상 사용자 조회 및 검증
 *
 * - 사원 ID를 기준으로 사용자 계정 조회
 * - 활성 사용자 여부 확인
 * - 인증 버전 일치 여부 확인
 * - 재직 상태 및 회원가입 완료 여부 확인
 *
 * @param employeeId 본인인증 대상 사원 ID
 * @param authVersion 본인인증 요청 당시 인증 버전
 */
async function getPasswordResetUser(
    employeeId: number,
    authVersion: number
) {
    if (
        !Number.isSafeInteger(employeeId) ||
        employeeId <= 0 ||
        !Number.isSafeInteger(authVersion) ||
        authVersion < 0 ||
        authVersion > 2147483647
    ) {
        return null;
    }

    const user = await prisma.users.findUnique({
        where: {
            employee_id: employeeId,
        },
        select: {
            user_id: true,
            employee_id: true,
            login_id: true,
            is_active: true,
            auth_version: true,
            employees: {
                select: {
                    employee_name: true,
                    birth_date: true,
                    mobile_phone: true,
                    employment_status: true,
                    registered_yn: true,
                },
            },
        },
    });

    if (
        !user ||
        !user.is_active ||
        user.auth_version !== authVersion ||
        // 재직 여부는 고정 영문 코드로 판단
        user.employees.employment_status !== EMPLOYMENT_STATUS.EMPLOYED ||
        user.employees.registered_yn !== "Y" ||
        !user.employees.birth_date ||
        !user.employees.mobile_phone
    ) {
        return null;
    }

    return user;
}

/**
 * 비밀번호 찾기용 본인인증 요청 및 세션 생성
 *
 * - 입력된 로그인 ID 정규화 및 유효성 검증
 * - 등록된 사용자 계정 조회
 * - 활성 상태 및 사원 재직 상태 확인
 * - 비밀번호 찾기 전용 인증 목적 설정
 * - 요청 당시 인증 버전 저장
 *
 * 계정 존재 여부에 따른 응답 차이를 방지하기 위해
 * 유효한 형식의 로그인 ID가 입력된 경우에는
 * 대상 계정이 없어도 동일한 형식의 세션을 생성합니다.
 *
 * @param loginId 비밀번호 찾기 대상 로그인 ID
 */
async function createPasswordResetIdentityVerification(
    loginId: string
) {
    const normalizedLoginId = normalizeLoginId(loginId);

    if (!validateLoginId(normalizedLoginId)) {
        throw new Error(LOGIN_ID_VALIDATION_MESSAGE);
    }

    // 비밀번호 찾기 대상 사용자 조회
    const user = await prisma.users.findUnique({
        where: {
            login_id: normalizedLoginId,
        },
        select: {
            employee_id: true,
            is_active: true,
            auth_version: true,
            employees: {
                select: {
                    employment_status: true,
                    registered_yn: true,
                    birth_date: true,
                    mobile_phone: true,
                },
            },
        },
    });

    /**
     * 비밀번호 찾기 가능 여부 확인
     *
     * - 활성 사용자 계정
     * - 재직 중인 사원
     * - 회원가입 완료 사원
     * - 필수 본인인증 정보 존재
     * - 유효한 인증 버전
     */
    const eligibleUser =
        user &&
        user.is_active &&
        // 재직 여부는 고정 영문 코드로 판단
        user.employees.employment_status === EMPLOYMENT_STATUS.EMPLOYED &&
        user.employees.registered_yn === "Y" &&
        user.employees.birth_date !== null &&
        user.employees.mobile_phone !== null &&
        Number.isSafeInteger(user.auth_version) &&
        user.auth_version >= 0 &&
        user.auth_version <= 2147483647
            ? user
            : null;

    /**
     * 비밀번호 찾기 전용 본인인증 세션 생성
     *
     * - 대상 계정이 없는 경우 사원 ID 및 인증 버전은 NULL
     * - 해당 세션은 본인인증 검증을 통과할 수 없음
     */
    return createVerificationSession(
        VERIFICATION_PURPOSE.PASSWORD_RESET,
        eligibleUser?.employee_id ?? null,
        eligibleUser?.auth_version ?? null
    );
}

/**
 * 비밀번호 찾기용 본인인증 세션 검증
 *
 * - 비밀번호 찾기 전용 인증 목적 확인
 * - 인증 요청 ID 및 세션 토큰 일치 여부 확인
 * - 인증 만료 및 사용 여부 확인
 * - 포트원 본인인증 결과 조회
 * - 사용자 인증 버전 일치 여부 확인
 * - 본인인증 정보와 사원 정보 비교
 * - 본인인증 상태 갱신
 */
async function validatePasswordResetIdentityVerification(
    identityVerificationId: string,
    sessionToken: string
) {
    // 본인인증 요청 ID 및 세션 토큰 유효성 검증
    if (
        !/^[a-f0-9]{32}$/.test(identityVerificationId) ||
        !/^[a-f0-9]{64}$/.test(sessionToken)
    ) {
        throw new Error(
            PASSWORD_RESET_VERIFICATION_MESSAGE
        );
    }

    const sessionTokenHash =
        hashSessionToken(sessionToken);

    // 비밀번호 찾기용 본인인증 세션 조회
    const verification =
        await prisma.identity_verifications.findUnique({
            where: {
                session_token_hash: sessionTokenHash,
            },
        });

    /**
     * 비밀번호 찾기 전용 인증 세션 검증
     *
     * - 회원가입용 인증 세션 사용 방지
     */
    if (
        !verification ||
        verification.verification_purpose !==
        VERIFICATION_PURPOSE.PASSWORD_RESET ||
        verification.identity_verification_id !==
        identityVerificationId
    ) {
        throw new Error(
            PASSWORD_RESET_VERIFICATION_MESSAGE
        );
    }

    // 인증 만료 여부 확인
    if (verification.expire_dt.getTime() <= Date.now()) {
        await expireVerificationSession(
            verification.verification_id,
            VERIFICATION_PURPOSE.PASSWORD_RESET
        );

        throw new Error(
            "본인인증 유효시간이 만료되었습니다."
        );
    }

    // 인증 상태 및 사용 여부 확인
    if (
        verification.verification_status !== "READY" ||
        verification.used_dt !== null
    ) {
        throw new Error(
            PASSWORD_RESET_VERIFICATION_MESSAGE
        );
    }

    /**
     * 포트원 본인인증 결과 조회
     *
     * - 대상 계정 존재 여부와 관계없이 인증 결과 조회
     * - 계정 존재 여부에 따른 처리 차이 최소화
     */
    const identity = await verifyIdentity(
        identityVerificationId
    );

    const verifiedDt = validateVerifiedDate(
        identity,
        verification.create_dt,
        verification.expire_dt
    );

    // 비밀번호 찾기 대상 계정 연결 여부 확인
    if (
        verification.employee_id === null ||
        verification.auth_version === null
    ) {
        throw new Error(
            PASSWORD_RESET_VERIFICATION_MESSAGE
        );
    }

    /**
     * 비밀번호 찾기 대상 사용자 재검증
     *
     * - 본인인증 요청 이후 인증 버전 변경 여부 확인
     * - 비밀번호 변경 또는 계정 상태 변경 여부 확인
     */
    const user = await getPasswordResetUser(
        verification.employee_id,
        verification.auth_version
    );

    if (
        !user ||
        !matchesEmployeeIdentity(user.employees, identity)
    ) {
        throw new Error(
            PASSWORD_RESET_VERIFICATION_MESSAGE
        );
    }

    /**
     * 비밀번호 찾기용 본인인증 상태 갱신
     *
     * - 인증 목적 및 인증 버전 일치 여부 확인
     * - 만료되지 않은 READY 상태에서만 갱신
     * - 중복 인증 요청 방지
     */
    const now = new Date();

    const updateResult =
        await prisma.identity_verifications.updateMany({
            where: {
                verification_id: verification.verification_id,
                session_token_hash: sessionTokenHash,
                verification_purpose:
                VERIFICATION_PURPOSE.PASSWORD_RESET,
                employee_id: user.employee_id,
                auth_version: user.auth_version,
                verification_status: "READY",
                used_dt: null,
                expire_dt: {
                    gt: now,
                },
            },
            data: {
                verification_status: "VERIFIED",
                verified_dt: verifiedDt,
                update_dt: now,
            },
        });

    if (updateResult.count !== 1) {
        throw new Error(
            PASSWORD_RESET_VERIFICATION_MESSAGE
        );
    }

    /**
     * 본인인증 검증 결과 반환
     *
     * - 사용자 ID 및 사원 ID는 반환하지 않음
     * - 인증 버전 및 세션 토큰은 반환하지 않음
     */
    return {
        identityVerificationId,
        expireDt: verification.expire_dt,
    };
}

/**
 * 비밀번호 재설정을 위한 본인인증 완료 세션 조회 및 검증
 *
 * - 비밀번호 찾기 전용 인증 목적 확인
 * - 본인인증 요청 ID 및 세션 토큰 일치 여부 확인
 * - 본인인증 완료 상태 확인
 * - 인증 만료 및 사용 여부 확인
 * - 대상 사용자 활성 상태 확인
 * - 사용자 인증 버전 일치 여부 확인
 * - 기존 포트원 본인인증 결과 재조회
 * - 본인인증 이후 사원 정보 변경 여부 확인
 *
 * 동일 브라우저의 여러 탭에서 본인인증을 진행하는 경우
 * 쿠키가 공유되므로 화면에서 전달한 본인인증 요청 ID와
 * 쿠키에 연결된 인증 세션의 요청 ID를 비교합니다.
 *
 * 실제 인증 세션 사용 처리 및 비밀번호 변경은
 * 비밀번호 재설정 서비스의 동일 트랜잭션에서 처리합니다.
 *
 * @param sessionToken 비밀번호 찾기용 본인인증 세션 토큰
 * @param identityVerificationId 화면에서 전달한 본인인증 요청 ID
 */
async function getVerifiedPasswordResetSession(
    sessionToken: string,
    identityVerificationId: string
) {
    /**
     * 본인인증 세션 토큰 및 요청 ID 유효성 검증
     */
    if (
        !/^[a-f0-9]{64}$/.test(sessionToken) ||
        !/^[a-f0-9]{32}$/.test(identityVerificationId)
    ) {
        return null;
    }

    const sessionTokenHash =
        hashSessionToken(sessionToken);

    // 비밀번호 찾기용 본인인증 완료 세션 조회
    const verification =
        await prisma.identity_verifications.findUnique({
            where: {
                session_token_hash: sessionTokenHash,
            },
        });

    /**
     * 비밀번호 찾기 전용 인증 세션 유효성 검증
     *
     * - 인증 목적 일치 여부 확인
     * - 화면의 본인인증 요청 ID와 DB 요청 ID 비교
     * - 대상 사원 및 인증 버전 존재 여부 확인
     * - 인증 완료 상태 및 사용 여부 확인
     * - 인증 만료 여부 확인
     */
    if (
        !verification ||
        verification.verification_purpose !==
        VERIFICATION_PURPOSE.PASSWORD_RESET ||
        verification.identity_verification_id !==
        identityVerificationId ||
        verification.employee_id === null ||
        verification.auth_version === null ||
        verification.verification_status !== "VERIFIED" ||
        verification.verified_dt === null ||
        verification.used_dt !== null ||
        verification.expire_dt.getTime() <= Date.now()
    ) {
        return null;
    }

    // 비밀번호 찾기 대상 사용자 재검증
    const user = await getPasswordResetUser(
        verification.employee_id,
        verification.auth_version
    );

    if (!user) {
        return null;
    }

    /**
     * 기존 포트원 본인인증 결과 재조회
     *
     * - 새로운 본인인증 요청을 생성하지 않음
     * - 본인인증 이후 사원 정보 변경 여부 재검증
     */
    const identity = await verifyIdentity(
        verification.identity_verification_id
    );

    if (!matchesEmployeeIdentity(user.employees, identity)) {
        return null;
    }

    // 외부 API 조회 이후 세션 만료 여부 재확인
    if (verification.expire_dt.getTime() <= Date.now()) {
        return null;
    }

    /**
     * 비밀번호 재설정 서비스에서 사용할 인증 정보 반환
     *
     * - 서버 내부에서만 사용
     * - 비밀번호 재설정 트랜잭션에서 재검증
     * - 클라이언트에 직접 반환하지 않음
     */
    return {
        verificationId: verification.verification_id,
        identityVerificationId:
        verification.identity_verification_id,
        sessionTokenHash,
        userId: user.user_id,
        employeeId: user.employee_id,
        authVersion: user.auth_version,
        employeeName: identity.name,
        birthDate: identity.birthDate,
        mobilePhone: normalizePhoneNumber(
            identity.phoneNumber
        ),
        expireDt: verification.expire_dt,
    };
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedCreateIdentityVerification = withServiceLogging(
    "IDENTITY_VERIFICATION",
    "createIdentityVerification",
    createIdentityVerification
);
export { tracedCreateIdentityVerification as createIdentityVerification };

const tracedVerifyIdentity = withServiceLogging(
    "IDENTITY_VERIFICATION",
    "verifyIdentity",
    verifyIdentity
);
export { tracedVerifyIdentity as verifyIdentity };

const tracedValidateIdentityVerification = withServiceLogging(
    "IDENTITY_VERIFICATION",
    "validateIdentityVerification",
    validateIdentityVerification
);
export { tracedValidateIdentityVerification as validateIdentityVerification };

const tracedGetVerifiedIdentitySession = withServiceLogging(
    "IDENTITY_VERIFICATION",
    "getVerifiedIdentitySession",
    getVerifiedIdentitySession
);
export { tracedGetVerifiedIdentitySession as getVerifiedIdentitySession };

const tracedCreatePasswordResetIdentityVerification = withServiceLogging(
    "IDENTITY_VERIFICATION",
    "createPasswordResetIdentityVerification",
    createPasswordResetIdentityVerification
);
export { tracedCreatePasswordResetIdentityVerification as createPasswordResetIdentityVerification };

const tracedValidatePasswordResetIdentityVerification = withServiceLogging(
    "IDENTITY_VERIFICATION",
    "validatePasswordResetIdentityVerification",
    validatePasswordResetIdentityVerification
);
export { tracedValidatePasswordResetIdentityVerification as validatePasswordResetIdentityVerification };

const tracedGetVerifiedPasswordResetSession = withServiceLogging(
    "IDENTITY_VERIFICATION",
    "getVerifiedPasswordResetSession",
    getVerifiedPasswordResetSession
);
export { tracedGetVerifiedPasswordResetSession as getVerifiedPasswordResetSession };
