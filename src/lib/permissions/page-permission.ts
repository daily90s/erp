import { authenticateAccessToken } from "@/lib/auth/api-auth";
import { authCacheReader } from "@/features/auth/cache-read";

/**
 * 업무 페이지 공통 접근 권한 검사
 *
 * 1. JWT 및 사용자 활성 상태 확인
 * 2. 사용자의 유효 권한 조회
 * 3. 요청한 메뉴 접근 권한 확인
 *
 * 실제 페이지 접근 허용 및 리다이렉트 처리는
 * 호출하는 측에서 담당합니다.
 *
 * @param menuCode - 접근하려는 메뉴 코드
 * @param token - 사용자 인증 JWT
 * @returns 페이지 접근 권한 검사 결과
 */
export async function checkPagePermission(
    menuCode: string,
    token: string | undefined
) {

    // 1. 로그인 인증 및 계정 활성 상태 확인
    const user = await authenticateAccessToken(token);

    if (!user) {
        return {
            success: false,
            status: 401,
            redirectPath: "/login",
        } as const;
    }

    // 2. DB 버전이 검증된 유효 권한 조회 (캐시 장애 시 DB 직접 조회)
    const effectivePermissions =
        await authCacheReader.getPermissions(user.userId);

    // 3. SYS 계층을 포함한 유효 메뉴 권한으로 접근을 판단합니다.
    // ADMIN 전용 관리 기능은 개별 API에서 별도로 검사합니다.
    if (!effectivePermissions.menus.includes(menuCode)) {

        // 대시보드 접근 권한 확인
        const canAccessDashboard =
            effectivePermissions.menus.includes("DASHBOARD");

        return {
            success: false,
            status: 403,
            redirectPath: canAccessDashboard ? "/" : null,
        } as const;
    }

    // 4. 접근 허용 및 인증 정보 반환
    return {
        success: true,
        user,
        effectivePermissions,
    } as const;
}
