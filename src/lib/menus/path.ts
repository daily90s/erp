import { prisma } from "@/lib/database/prisma";

/**
 * 메뉴 경로 정규화
 *
 * - URL 끝의 슬래시 제거
 * - 루트 경로(/) 유지
 */
export function normalizeMenuPath(
    pathname: string
): string {
    return pathname.replace(/\/+$/, "") || "/";
}

/**
 * DB 기반 메뉴 코드 조회
 *
 * - 등록된 메뉴 경로 기준으로 조회
 * - 비활성 메뉴도 조회 대상에 포함
 * - 실제 접근 가능 여부는 공통 권한 검사에서 판단
 * - 등록되지 않은 경로는 null 반환
 *
 * 서버에서만 사용하는 함수입니다.
 */
export async function getMenuCodeByPath(
    pathname: string
): Promise<string | null> {

    const normalizedPath =
        normalizeMenuPath(pathname);

    const menu = await prisma.menus.findFirst({
        where: {
            menu_path: normalizedPath,
        },
        select: {
            menu_code: true,
            menu_path: true,
        },
    });

    // DB 조회 결과와 실제 요청 경로 비교
    if (
        !menu ||
        menu.menu_path !== normalizedPath
    ) {
        return null;
    }

    return menu.menu_code;
}