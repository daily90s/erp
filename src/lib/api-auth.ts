import { cookies } from "next/headers";
import { verifyAccessToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * JWT 기반 공통 사용자 인증 검사
 *
 * 1. JWT 존재 여부 확인
 * 2. JWT 서명 및 만료 검증
 * 3. DB 사용자 존재 여부 확인
 * 4. 사용자 활성 상태 확인
 * 5. 인증된 사용자 정보 및 JWT 만료 시간 반환
 *
 * API, Proxy 및 SSE에서 공통으로 사용합니다.
 *
 * @param token - 사용자 인증 JWT
 * @returns 인증된 사용자 정보 및 만료 시간 또는 null
 */
export async function authenticateAccessToken(
    token: string | undefined
) {

    // 1. JWT 존재 여부 확인
    if (!token) {
        return null;
    }

    // 2. JWT 서명 및 만료 검증
    const payload = await verifyAccessToken(token);

    if (!payload) {
        return null;
    }

    // 3. DB 사용자 정보 조회
    const user = await prisma.users.findUnique({
        where: {
            user_id: payload.userId,
        },
        select: {
            user_id: true,
            employee_id: true,
            login_id: true,
            is_active: true,
        },
    });

    // 4. 사용자 존재 여부 및 활성 상태 확인
    if (!user || !user.is_active) {
        return null;
    }

    // 5. 인증된 사용자 정보 및 JWT 만료 시간 반환
    return {
        userId: user.user_id,
        employeeId: user.employee_id,
        loginId: user.login_id,
        expiresAt: payload.expiresAt,
    };
}

/**
 * API 공통 로그인 인증 검사
 *
 * 서버 쿠키에서 JWT를 추출한 후
 * 공통 사용자 인증 함수를 호출합니다.
 *
 * @returns 인증된 사용자 정보 및 만료 시간 또는 null
 */
export async function getAuthenticatedUser() {

    // 인증 쿠키 조회
    const cookieStore = await cookies();
    const token = cookieStore.get("access_token")?.value;

    // 공통 사용자 인증 검사
    return authenticateAccessToken(token);
}