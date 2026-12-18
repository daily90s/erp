/**
 * 빠른 메뉴 등록 가능 항목
 */
export interface FavoriteMenuOption {
    menuId: number;
    menuCode: string;
    menuName: string;
    menuPath: string;
    menuIcon: string | null;
}

/**
 * 사용자별 빠른 메뉴
 */
export interface FavoriteMenuItem
    extends FavoriteMenuOption {

    sortOrder: number;
}

/**
 * 빠른 메뉴 조회 결과
 */
export interface FavoriteMenuResult {

    // 등록 가능한 메뉴 목록
    availableMenus: FavoriteMenuOption[];

    // 사용자에게 등록된 빠른 메뉴 목록
    favorites: FavoriteMenuItem[];
}

/**
 * 빠른 메뉴 저장 요청
 *
 * 배열의 순서를 기준으로 표시 순서를 결정한다.
 */
export interface FavoriteMenuInput {
    menuIds: number[];
}
