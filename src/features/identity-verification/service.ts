import { randomBytes, createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * 본인인증 세션 유효시간 (10분)
 */
const IDENTITY_VERIFICATION_EXPIRATION_MS = 10 * 60 * 1000;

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
 * 최초 로그인 사원의 회원가입 가능 여부 검증
 *
 * - 사원 존재 여부 확인
 * - 재직 상태 확인
 * - 회원가입 여부 확인
 * - 기존 사용자 계정 존재 여부 확인
 *
 * @param employeeId 최초 로그인 사원 ID
 */
async function validateRegistrationEmployee(employeeId: number) {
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

    // 재직 상태 확인
    if (employee.employment_status !== "재직") {
        throw new Error("회원가입이 가능한 재직 상태가 아닙니다.");
    }

    // 기존 회원가입 여부 및 계정 존재 여부 확인
    if (
        employee.registered_yn !== "N" ||
        employee.users !== null
    ) {
        throw new Error("이미 회원가입이 완료된 사원입니다.");
    }

    return employee;
}

/**
 * 본인인증 요청 및 세션 생성
 *
 * - 최초 로그인 사원의 회원가입 가능 여부 검증
 * - 포트원 본인인증 요청 ID 생성
 * - 암호학적으로 안전한 세션 토큰 생성
 * - 세션 토큰 해시 생성
 * - 인증 만료 일시 설정
 * - 최초 로그인 사원과 본인인증 요청 정보 연결
 *
 * @param employeeId 최초 로그인 사원 ID
 */
export async function createIdentityVerification(
    employeeId: number
) {
    /**
     * 최초 로그인 사원의 회원가입 가능 여부 검증
     */
    const employee = await validateRegistrationEmployee(
        employeeId
    );

    /**
     * 포트원 본인인증 요청 ID 생성
     *
     * - 16바이트 난수
     * - 32자리 영문 및 숫자 문자열
     */
    const identityVerificationId = randomBytes(16).toString("hex");

    /**
     * 본인인증 세션 토큰 생성
     *
     * - 32바이트 난수
     * - 64자리 영문 및 숫자 문자열
     */
    const sessionToken = randomBytes(32).toString("hex");

    /**
     * 세션 토큰 해시 생성
     */
    const sessionTokenHash = hashSessionToken(sessionToken);

    /**
     * 인증 만료 일시 설정
     */
    const expireDt = new Date(
        Date.now() + IDENTITY_VERIFICATION_EXPIRATION_MS
    );

    /**
     * 본인인증 요청 정보 저장
     *
     * - 최초 로그인 사원 ID를 요청 시점부터 저장
     */
    await prisma.identity_verifications.create({
        data: {
            identity_verification_id: identityVerificationId,
            session_token_hash: sessionTokenHash,
            employee_id: employee.employee_id,
            verification_status: "READY",
            expire_dt: expireDt,
        },
    });

    /**
     * 본인인증 요청 API에서 사용할 정보 반환
     *
     * - 본인인증 ID는 클라이언트에 전달
     * - 세션 토큰은 HttpOnly 쿠키에 저장
     */
    return {
        identityVerificationId,
        sessionToken,
        expireDt,
    };
}

/**
 * 포트원 본인인증 결과 조회 및 검증
 *
 * - 본인인증 ID를 기준으로 포트원 REST API 호출
 * - 서버 환경변수의 API Secret을 사용
 * - 본인인증 성공 여부 확인
 * - 인증된 성명, 생년월일, 휴대전화 번호 반환
 */
export async function verifyIdentity(
    identityVerificationId: string
) {
    const apiSecret = process.env.PORTONE_API_SECRET;

    /**
     * API Secret 설정 확인
     */
    if (!apiSecret) {
        throw new Error("포트원 API Secret이 설정되지 않았습니다.");
    }

    /**
     * 본인인증 ID 유효성 검사
     */
    if (!/^[a-zA-Z0-9]{1,40}$/.test(identityVerificationId)) {
        throw new Error("유효하지 않은 본인인증 ID입니다.");
    }

    /**
     * 포트원 본인인증 단건 조회 API 호출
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

    /**
     * 외부 API 응답 검사
     */
    if (!response.ok) {
        throw new Error(
            `본인인증 결과 조회에 실패했습니다. (${response.status})`
        );
    }

    const result: PortOneIdentityVerification =
        await response.json();

    /**
     * 본인인증 일치 여부 및 완료 상태 검사
     */
    if (
        result.id !== identityVerificationId ||
        result.status !== "VERIFIED"
    ) {
        throw new Error("본인인증이 완료되지 않았습니다.");
    }

    /**
     * 인증된 고객 정보 확인
     */
    const customer = result.verifiedCustomer;

    if (
        !customer ||
        !customer.name ||
        !customer.birthDate ||
        !customer.phoneNumber ||
        !result.verifiedAt
    ) {
        throw new Error("필수 본인인증 정보가 누락되었습니다.");
    }

    /**
     * 회원가입 검증에 필요한 정보만 반환
     */
    return {
        identityVerificationId: result.id,
        name: customer.name,
        birthDate: customer.birthDate,
        phoneNumber: customer.phoneNumber,
        verifiedAt: result.verifiedAt,
    };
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
 * 본인인증 세션 및 사원 정보 검증
 *
 * - 본인인증 세션 유효성 확인
 * - 인증 요청 ID 일치 여부 확인
 * - 최초 로그인 사원 ID 일치 여부 확인
 * - 인증 만료 및 사용 여부 확인
 * - 포트원 본인인증 결과 조회
 * - 최초 로그인 사원의 성명, 생년월일, 휴대전화 번호 비교
 * - 재직 상태 및 회원가입 여부 확인
 * - 본인인증 상태 갱신
 *
 * @param identityVerificationId 본인인증 요청 ID
 * @param sessionToken 본인인증 세션 토큰
 * @param employeeId 최초 로그인 사원 ID
 */
export async function validateIdentityVerification(
    identityVerificationId: string,
    sessionToken: string,
    employeeId: number
) {
    /**
     * 본인인증 요청 ID 및 세션 토큰 유효성 검사
     */
    if (
        !/^[a-f0-9]{32}$/.test(identityVerificationId) ||
        !/^[a-f0-9]{64}$/.test(sessionToken) ||
        !Number.isSafeInteger(employeeId) ||
        employeeId <= 0
    ) {
        throw new Error("유효하지 않은 본인인증 요청입니다.");
    }

    /**
     * 세션 토큰 해시 생성
     */
    const sessionTokenHash = hashSessionToken(sessionToken);

    /**
     * 본인인증 세션 조회
     */
    const verification =
        await prisma.identity_verifications.findUnique({
            where: {
                session_token_hash: sessionTokenHash,
            },
        });

    /**
     * 인증 세션, 요청 ID 및 최초 로그인 사원 일치 여부 확인
     */
    if (
        !verification ||
        verification.identity_verification_id !==
        identityVerificationId ||
        verification.employee_id !== employeeId
    ) {
        throw new Error("유효하지 않은 본인인증 세션입니다.");
    }

    /**
     * 인증 만료 여부 확인
     */
    if (verification.expire_dt.getTime() <= Date.now()) {
        await prisma.identity_verifications.updateMany({
            where: {
                verification_id: verification.verification_id,
                verification_status: {
                    in: ["READY", "VERIFIED"],
                },
                used_dt: null,
            },
            data: {
                verification_status: "EXPIRED",
                update_dt: new Date(),
            },
        });

        throw new Error("본인인증 유효시간이 만료되었습니다.");
    }

    /**
     * 인증 상태 및 사용 여부 확인
     */
    if (
        verification.verification_status !== "READY" ||
        verification.used_dt !== null
    ) {
        throw new Error("처리할 수 없는 본인인증 요청입니다.");
    }

    /**
     * 최초 로그인 사원의 회원가입 가능 여부 검증
     */
    const employee = await validateRegistrationEmployee(
        employeeId
    );

    /**
     * 포트원 본인인증 결과 조회
     */
    const identity = await verifyIdentity(
        identityVerificationId
    );

    /**
     * 본인인증 완료 일시 검증
     */
    const verifiedDt = new Date(identity.verifiedAt);

    console.log("본인인증 시간 검증", {
        verifiedDt: verifiedDt.toISOString(),
        createDt: verification.create_dt.toISOString(),
        expireDt: verification.expire_dt.toISOString(),
        currentDt: new Date().toISOString(),
    });

    if (
        Number.isNaN(verifiedDt.getTime()) ||
        verifiedDt.getTime() <
        verification.create_dt.getTime() ||
        verifiedDt.getTime() > Date.now() + 5000 ||
        verifiedDt.getTime() >=
        verification.expire_dt.getTime()
    ) {
        throw new Error("유효하지 않은 본인인증 완료 일시입니다.");
    }

    /**
     * 생년월일 형식 검증 및 변환
     */
    if (!/^\d{4}-\d{2}-\d{2}$/.test(identity.birthDate)) {
        throw new Error("유효하지 않은 생년월일입니다.");
    }

    const birthDate = new Date(
        `${identity.birthDate}T00:00:00.000Z`
    );

    if (
        Number.isNaN(birthDate.getTime()) ||
        birthDate.toISOString().slice(0, 10) !==
        identity.birthDate
    ) {
        throw new Error("유효하지 않은 생년월일입니다.");
    }

    /**
     * 인증된 휴대전화 번호 정규화
     */
    const phoneNumber = normalizePhoneNumber(
        identity.phoneNumber
    );

    if (!/^010\d{8}$/.test(phoneNumber)) {
        throw new Error("유효하지 않은 휴대전화 번호입니다.");
    }

    /**
     * 최초 로그인 사원과 본인인증 정보 일치 여부 확인
     *
     * - 성명 비교
     * - 생년월일 비교
     * - 휴대전화 번호 비교
     */
    if (
        employee.employee_name !== identity.name ||
        !employee.birth_date ||
        employee.birth_date.toISOString().slice(0, 10) !==
        identity.birthDate ||
        !employee.mobile_phone ||
        normalizePhoneNumber(employee.mobile_phone) !==
        phoneNumber
    ) {
        throw new Error(
            "최초 로그인 사원 정보와 본인인증 정보가 일치하지 않습니다."
        );
    }

    /**
     * 본인인증 상태 갱신
     *
     * - 최초 로그인 사원 ID가 일치하는 경우에만 갱신
     * - 만료되지 않은 READY 상태에서만 갱신
     * - 중복 요청에 의한 인증 상태 변경 방지
     */
    const updateResult =
        await prisma.identity_verifications.updateMany({
            where: {
                verification_id: verification.verification_id,
                employee_id: employeeId,
                verification_status: "READY",
                used_dt: null,
                expire_dt: {
                    gt: new Date(),
                },
            },
            data: {
                verification_status: "VERIFIED",
                verified_dt: verifiedDt,
                update_dt: new Date(),
            },
        });

    if (updateResult.count !== 1) {
        throw new Error("본인인증 상태를 갱신할 수 없습니다.");
    }

    /**
     * 본인인증 검증 결과 반환
     */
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
 * - 본인인증 세션 토큰 유효성 확인
 * - 최초 로그인 사원 ID 일치 여부 확인
 * - 본인인증 완료 상태 확인
 * - 인증 만료 및 사용 여부 확인
 * - 최초 로그인 사원의 회원가입 가능 여부 확인
 * - 본인인증 이후 사원 정보 변경 여부 확인
 * - 회원가입 화면에 필요한 사원 정보 반환
 *
 * @param sessionToken 본인인증 세션 토큰
 * @param employeeId 최초 로그인 사원 ID
 */
export async function getVerifiedIdentitySession(
    sessionToken: string,
    employeeId: number
) {
    /**
     * 세션 토큰 및 사원 ID 유효성 검사
     */
    if (
        !/^[a-f0-9]{64}$/.test(sessionToken) ||
        !Number.isSafeInteger(employeeId) ||
        employeeId <= 0
    ) {
        return null;
    }

    /**
     * 본인인증 세션 토큰 해시 생성
     */
    const sessionTokenHash = hashSessionToken(sessionToken);

    /**
     * 본인인증 완료 세션 조회
     */
    const verification =
        await prisma.identity_verifications.findUnique({
            where: {
                session_token_hash: sessionTokenHash,
            },
        });

    /**
     * 본인인증 세션 유효성 검증
     */
    if (
        !verification ||
        verification.employee_id !== employeeId ||
        verification.verification_status !== "VERIFIED" ||
        verification.verified_dt === null ||
        verification.used_dt !== null ||
        verification.expire_dt.getTime() <= Date.now()
    ) {
        return null;
    }

    /**
     * 최초 로그인 사원의 회원가입 가능 여부 및 기본정보 조회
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

    /**
     * 사원의 재직 상태 및 회원가입 여부 확인
     */
    if (
        !employee ||
        employee.employment_status !== "재직" ||
        employee.registered_yn !== "N" ||
        employee.users !== null
    ) {
        return null;
    }

    /**
     * 본인인증 필수 사원 정보 확인
     */
    if (
        !employee.birth_date ||
        !employee.mobile_phone
    ) {
        return null;
    }

    /**
     * 생년월일 및 휴대전화 번호 정규화
     */
    const birthDate = employee.birth_date
        .toISOString()
        .slice(0, 10);

    const mobilePhone = normalizePhoneNumber(
        employee.mobile_phone
    );

    /**
     * 휴대전화 번호 형식 검증
     */
    if (!/^010\d{8}$/.test(mobilePhone)) {
        return null;
    }

    /**
     * 기존 포트원 본인인증 결과 재조회
     *
     * - 새로운 본인인증 요청을 생성하지 않음
     * - 기존 인증 결과를 기준으로 사원 정보 재검증
     */
    const identity = await verifyIdentity(
        verification.identity_verification_id
    );

    /**
     * 본인인증 이후 사원 정보 변경 여부 확인
     */
    if (
        employee.employee_name !== identity.name ||
        birthDate !== identity.birthDate ||
        mobilePhone !== normalizePhoneNumber(
            identity.phoneNumber
        )
    ) {
        return null;
    }

    /**
     * 외부 API 조회 이후 세션 만료 여부 재확인
     */
    if (verification.expire_dt.getTime() <= Date.now()) {
        return null;
    }

    /**
     * 검증된 본인인증 세션 및 사원 정보 반환
     */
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