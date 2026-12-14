/**
 * 로그인 인증 전용 페이지 경로
 *
 * 로그인한 사용자라면 별도의 메뉴 접근 권한 없이
 * 접근할 수 있는 페이지를 관리합니다.
 *
 * - 로그인 인증 필수
 * - 사용자 활성 상태 확인 필수
 * - DB 메뉴 등록 불필요
 * - 별도 메뉴 접근 권한 불필요
 *
 * 서버 Proxy와 클라이언트 PagePermissionGuard에서
 * 공통으로 사용합니다.
 */
const AUTHENTICATED_PAGE_PATHS = new Set([
    "/profile",
]);

/**
 * 로그인 인증 전용 페이지 여부 확인
 *
 * 요청 경로의 마지막 슬래시를 제거한 후
 * 인증 전용 페이지 목록에 등록되어 있는지 확인합니다.
 *
 * 등록된 경로와 정확하게 일치하는 경우에만
 * 로그인 인증 전용 페이지로 판단합니다.
 *
 * @param pathname - 현재 페이지 경로
 * @returns 로그인 인증 전용 페이지 여부
 */
export function isAuthenticatedPagePath(
    pathname: string
): boolean {

    // 페이지 경로 정규화
    const normalizedPath =
        pathname.replace(/\/+$/, "") || "/";

    // 로그인 인증 전용 페이지 여부 확인
    return AUTHENTICATED_PAGE_PATHS.has(
        normalizedPath
    );
}