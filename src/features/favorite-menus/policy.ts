/**
 * 빠른 메뉴 최대 등록 개수
 */
export const MAX_FAVORITE_MENUS = 9;

/**
 * 빠른 메뉴 접근에 필요한 홈 화면 권한
 */
export const FAVORITE_MENU_PERMISSION_CODE =
    "DASHBOARD_READ";

/**
 * 빠른 메뉴 등록 제외 대상
 */
export const EXCLUDED_FAVORITE_MENU_CODES:
    ReadonlySet<string> = new Set([
        "DASHBOARD",
    ]);

/**
 * 빠른 메뉴 검증 메시지
 */
export const FAVORITE_MENU_MESSAGES = {
    INVALID_INPUT:
        "빠른 메뉴 설정 정보가 올바르지 않습니다.",

    MAX_COUNT_EXCEEDED:
        `빠른 메뉴는 최대 ${MAX_FAVORITE_MENUS}개까지 등록할 수 있습니다.`,

    MENU_CHANGED:
        "메뉴 목록이 변경되었습니다. 다시 선택해 주세요.",

    LOAD_FAILED:
        "빠른 메뉴 조회에 실패했습니다.",

    SAVE_FAILED:
        "빠른 메뉴 저장에 실패했습니다.",
} as const;
