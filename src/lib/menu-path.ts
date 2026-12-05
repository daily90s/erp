import { MENU_REGISTRY } from "@/features/permissions/registry";

/**
 * 업무 페이지 URL과 메뉴 코드 매핑
 *
 * - Registry에 등록된 메뉴를 기준으로 구성
 * - URL이 없는 상위 메뉴 그룹은 제외
 * - 서버 및 클라이언트에서 공통 사용
 */
const menuPathMap = new Map<string, string>();

for (const menu of MENU_REGISTRY) {

    // 실제 페이지 URL이 없는 메뉴 그룹은 제외
    if (menu.menuPath === null) {
        continue;
    }

    menuPathMap.set(
        menu.menuPath,
        menu.menuCode
    );
}

/**
 * 요청한 URL에 해당하는 메뉴 코드 조회
 *
 * - URL 끝의 슬래시 제거
 * - 루트 경로(/)는 그대로 유지
 * - 등록되지 않은 URL은 null 반환
 *
 * @param pathname - 요청한 페이지 경로
 * @returns 메뉴 코드 또는 null
 */
export function getMenuCodeByPath(
    pathname: string
): string | null {

    // URL 경로 정규화
    const normalizedPath =
        pathname.replace(/\/+$/, "") || "/";

    // Registry 기반 메뉴 코드 조회
    return menuPathMap.get(normalizedPath) ?? null;
}