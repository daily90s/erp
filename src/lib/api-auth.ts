import { cookies } from "next/headers";
import { verifyAccessToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * API 공통 로그인 인증 검사
 *
 * 1. 쿠키에서 JWT 추출
 * 2. JWT 서명 및 만료 검증
 * 3. DB 사용자 존재 여부 확인
 * 4. 사용자 활성 상태 확인
 *
 * @returns 인증된 사용자 정보 또는 null
 */
export async function getAuthenticatedUser() {
    const cookieStore = await cookies();
    const token = cookieStore.get("access_token")?.value;

    if (!token) {
        return null;
    }

    const payload = await verifyAccessToken(token);

    if (!payload) {
        return null;
    }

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

    if (!user || !user.is_active) {
        return null;
    }

    return {
        userId: user.user_id,
        employeeId: user.employee_id,
        loginId: user.login_id,
    };
}