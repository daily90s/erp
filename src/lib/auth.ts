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
 */
export interface AuthPayload {
    userId: number;
    employeeId: number;
    loginId: string;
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
 * @param user 인증된 사용자 정보
 * @returns 서명된 JWT 문자열
 */
export async function createAccessToken(
    user: AuthPayload
): Promise<string> {
    return new SignJWT({
        employeeId: user.employeeId,
        loginId: user.loginId,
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
 * - JWT 만료 시간 반환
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
            requiredClaims: ["sub", "iat", "exp"],
        });

        // 최초 로그인 전용 토큰은 정식 로그인 인증에서 제외
        if (payload.tokenType === "INITIAL_LOGIN") {
            return null;
        }

        const userId = Number(payload.sub);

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

        // JWT 만료 시간을 밀리초 단위로 변환
        const expiresAt = payload.exp * 1000;

        if (!Number.isSafeInteger(expiresAt)) {
            return null;
        }

        return {
            userId,
            employeeId: payload.employeeId,
            loginId: payload.loginId,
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