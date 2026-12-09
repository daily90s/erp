/**
 * 메뉴 사용 상태
 */
export type MenuStatus = "Y" | "N";

/**
 * 메뉴 관리 조회 데이터
 */
export interface Menu {
    menu_id: number;
    parent_menu_id: number | null;
    menu_code: string;
    menu_name: string;
    menu_path: string | null;
    menu_icon: string | null;
    sort_order: number;
    use_yn: MenuStatus;

    // 시스템 보호 대상 여부
    is_protected: boolean;

    // 상위 메뉴 상태까지 반영한 실제 사용 가능 여부
    is_available: boolean;
}

/**
 * 메뉴 트리 구성 데이터
 */
export interface MenuTreeNode extends Menu {
    children: MenuTreeNode[];
}

/**
 * 메뉴 등록 요청 데이터
 */
export interface CreateMenuInput {
    parentMenuId: number | null;
    menuCode: string;
    menuName: string;
    menuPath: string | null;
    menuIcon: string | null;
    sortOrder: number;
    useYn: MenuStatus;
}

/**
 * 메뉴 수정 요청 데이터
 *
 * 메뉴 코드는 수정할 수 없습니다.
 */
export interface UpdateMenuInput {
    parentMenuId?: number | null;
    menuName?: string;
    menuPath?: string | null;
    menuIcon?: string | null;
    sortOrder?: number;
    useYn?: MenuStatus;
}