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
 * @param token JWT 문자열
 * @returns 검증된 사용자 정보 또는 null
 */
export async function verifyAccessToken(
    token: string
): Promise<AuthPayload | null> {
    try {
        const { payload } = await jwtVerify(token, getJwtSecret(), {
            algorithms: ["HS256"],
        });

        const userId = Number(payload.sub);

        if (
            !Number.isSafeInteger(userId) ||
            userId <= 0 ||
            typeof payload.employeeId !== "number" ||
            !Number.isSafeInteger(payload.employeeId) ||
            typeof payload.loginId !== "string"
        ) {
            return null;
        }

        return {
            userId,
            employeeId: payload.employeeId,
            loginId: payload.loginId,
        };
    } catch {
        return null;
    }
}