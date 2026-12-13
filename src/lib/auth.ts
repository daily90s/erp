import { SignJWT, jwtVerify } from "jose";

/**
 * JWT 서명에 사용할 비밀키
 */
function getJwtSecret(): Uint8Array {
    const secret = process.env.JWT_SECRET;

    if (!secret) {
        throw new Error("JWT_SECRET 환경변수가 설정되지 않았습니다.");
    }

    return new TextEncoder().encode(secret);
}

/**
 * JWT에 저장할 사용자 정보
 *
 * authVersion:
 * JWT 발급 당시 사용자의 인증 버전입니다.
 *
 * 비밀번호 변경, 계정 비활성화 등의 처리로
 * DB의 인증 버전이 변경되면 기존 JWT는
 * 공통 사용자 인증 검사에서 무효화됩니다.
 */
export interface AuthPayload {
    userId: number;
    employeeId: number;
    loginId: string;
    authVersion: number;
}

/**
 * 검증 완료된 정식 로그인 JWT 정보
 *
 * expiresAt은 JWT 만료 시간을
 * 밀리초(ms) 단위로 반환한다.
 */
export interface VerifiedAuthPayload extends AuthPayload {
    expiresAt: number;
}

/**
 * 최초 로그인 JWT에 저장할 사원 정보
 */
export interface InitialLoginPayload {
    employeeId: number;
    employeeNumber: string;
}

/**
 * 로그인 성공 시 JWT 발급
 *
 * - 사용자 식별 정보 저장
 * - 로그인 인증 시점의 인증 버전 저장
 * - 유효시간 1시간
 *
 * @param user 인증된 사용자 정보
 * @returns 서명된 JWT 문자열
 */
export async function createAccessToken(
    user: AuthPayload
): Promise<string> {
    return new SignJWT({
        employeeId: user.employeeId,
        loginId: user.loginId,
        authVersion: user.authVersion,
    })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(String(user.userId))
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(getJwtSecret());
}

/**
 * JWT 서명 및 만료 여부 검증
 *
 * - JWT 필수 클레임 검증
 * - 최초 로그인 전용 토큰 제외
 * - 사용자 식별 정보 유효성 검사
 * - 인증 버전 유효성 검사
 * - JWT 만료 시간 반환
 *
 * 인증 버전의 실제 일치 여부는
 * 공통 사용자 인증 모듈에서 DB 조회 후 검사합니다.
 *
 * @param token JWT 문자열
 * @returns 검증된 사용자 정보 및 만료 시간 또는 null
 */
export async function verifyAccessToken(
    token: string
): Promise<VerifiedAuthPayload | null> {
    try {
        const { payload } = await jwtVerify(token, getJwtSecret(), {
            algorithms: ["HS256"],
            requiredClaims: [
                "sub",
                "iat",
                "exp",
                "authVersion",
            ],
        });

        // 별도 인증 목적의 JWT는 정식 로그인 인증에서 제외
        if (payload.tokenType !== undefined) {
            return null;
        }

        const userId = Number(payload.sub);

        // 사용자 식별 정보 및 JWT 만료 정보 검증
        if (
            !Number.isSafeInteger(userId) ||
            userId <= 0 ||
            typeof payload.employeeId !== "number" ||
            !Number.isSafeInteger(payload.employeeId) ||
            typeof payload.loginId !== "string" ||
            typeof payload.exp !== "number" ||
            !Number.isSafeInteger(payload.exp) ||
            payload.exp <= 0
        ) {
            return null;
        }

        /**
         * JWT 인증 버전 유효성 검사
         *
         * - 숫자 타입 여부 확인
         * - 안전한 정수 여부 확인
         * - 음수 값 제외
         * - MySQL INT 타입의 최대 범위 확인
         *
         * 인증 버전이 없는 기존 JWT도 허용하지 않습니다.
         */
        if (
            typeof payload.authVersion !== "number" ||
            !Number.isSafeInteger(payload.authVersion) ||
            payload.authVersion < 0 ||
            payload.authVersion > 2147483647
        ) {
            return null;
        }

        // JWT 만료 시간을 밀리초 단위로 변환
        const expiresAt = payload.exp * 1000;

        if (!Number.isSafeInteger(expiresAt)) {
            return null;
        }

        return {
            userId,
            employeeId: payload.employeeId,
            loginId: payload.loginId,
            authVersion: payload.authVersion,
            expiresAt,
        };
    } catch {
        return null;
    }
}

/**
 * 최초 로그인 성공 시 전용 JWT 발급
 *
 * - 미가입 사원의 본인인증 및 회원가입에만 사용
 * - 정식 로그인 JWT와 용도를 구분
 * - 유효시간 10분
 *
 * @param employee 최초 로그인 인증 사원 정보
 * @returns 서명된 최초 로그인 JWT 문자열
 */
export async function createInitialLoginToken(
    employee: InitialLoginPayload
): Promise<string> {
    return new SignJWT({
        employeeId: employee.employeeId,
        employeeNumber: employee.employeeNumber,
        tokenType: "INITIAL_LOGIN",
    })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(String(employee.employeeId))
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign(getJwtSecret());
}

/**
 * 최초 로그인 JWT 서명 및 만료 여부 검증
 *
 * - 최초 로그인 전용 토큰 여부 확인
 * - 사원 식별 정보 유효성 검사
 *
 * @param token 최초 로그인 JWT 문자열
 * @returns 검증된 사원 정보 또는 null
 */
export async function verifyInitialLoginToken(
    token: string
): Promise<InitialLoginPayload | null> {
    try {
        const { payload } = await jwtVerify(token, getJwtSecret(), {
            algorithms: ["HS256"],
            requiredClaims: ["sub", "iat", "exp"],
        });

        // 최초 로그인 전용 토큰 여부 확인
        if (payload.tokenType !== "INITIAL_LOGIN") {
            return null;
        }

        const employeeId = Number(payload.sub);

        // 사원 식별 정보 유효성 검사
        if (
            !Number.isSafeInteger(employeeId) ||
            employeeId <= 0 ||
            typeof payload.employeeId !== "number" ||
            payload.employeeId !== employeeId ||
            typeof payload.employeeNumber !== "string" ||
            !payload.employeeNumber.trim()
        ) {
            return null;
        }

        return {
            employeeId,
            employeeNumber: payload.employeeNumber,
        };
    } catch {
        return null;
    }
}

/**
 * 강제 비밀번호 변경 전용 JWT 발급
 *
 * - 정식 로그인 JWT와 인증 목적 분리
 * - 사용자 식별 정보 및 인증 버전 저장
 * - 비밀번호 변경에만 사용
 * - 유효시간 10분
 */
export async function createPasswordChangeToken(
    user: AuthPayload
): Promise<string> {

    return new SignJWT({
        employeeId: user.employeeId,
        loginId: user.loginId,
        authVersion: user.authVersion,
        tokenType: "PASSWORD_CHANGE_REQUIRED",
    })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(String(user.userId))
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign(getJwtSecret());
}

/**
 * 강제 비밀번호 변경 전용 JWT 검증
 *
 * - JWT 서명 및 만료 여부 확인
 * - 강제 비밀번호 변경 전용 인증 목적 확인
 * - 사용자 식별 정보 검증
 * - 인증 버전 검증
 * - JWT 만료 시간 반환
 *
 * 실제 사용자 계정 상태 및 인증 버전 일치 여부는
 * 공통 사용자 인증 모듈에서 DB 조회 후 확인합니다.
 */
export async function verifyPasswordChangeToken(
    token: string
): Promise<VerifiedAuthPayload | null> {

    try {

        const { payload } = await jwtVerify(
            token,
            getJwtSecret(),
            {
                algorithms: ["HS256"],
                requiredClaims: [
                    "sub",
                    "iat",
                    "exp",
                    "authVersion",
                    "tokenType",
                ],
            }
        );

        // 강제 비밀번호 변경 전용 토큰 확인
        if (
            payload.tokenType !==
            "PASSWORD_CHANGE_REQUIRED"
        ) {
            return null;
        }

        const userId = Number(payload.sub);

        // 사용자 식별 정보 검증
        if (
            !Number.isSafeInteger(userId) ||
            userId <= 0 ||
            typeof payload.employeeId !== "number" ||
            !Number.isSafeInteger(payload.employeeId) ||
            payload.employeeId <= 0 ||
            typeof payload.loginId !== "string" ||
            !payload.loginId.trim() ||
            typeof payload.exp !== "number" ||
            !Number.isSafeInteger(payload.exp) ||
            payload.exp <= 0
        ) {
            return null;
        }

        // 인증 버전 유효성 검사
        if (
            typeof payload.authVersion !== "number" ||
            !Number.isSafeInteger(payload.authVersion) ||
            payload.authVersion < 0 ||
            payload.authVersion > 2147483647
        ) {
            return null;
        }

        // JWT 만료 시간을 밀리초 단위로 변환
        const expiresAt = payload.exp * 1000;

        if (!Number.isSafeInteger(expiresAt)) {
            return null;
        }

        return {
            userId,
            employeeId: payload.employeeId,
            loginId: payload.loginId,
            authVersion: payload.authVersion,
            expiresAt,
        };

    } catch {
        return null;
    }
}