/**
 * 사이드바 메뉴 공통 데이터 타입
 *
 * - 서버와 클라이언트에서 공통 사용
 * - DB 메뉴 정보를 기반으로 구성
 * - 사용자에게 접근이 허용된 메뉴만 포함
 * - 상위 및 하위 메뉴의 계층 구조 지원
 */
export interface SidebarMenu {

    // 메뉴 고유 ID
    menuId: number;

    // 메뉴 고유 코드
    menuCode: string;

    // 화면에 표시할 메뉴명
    menuName: string;

    // 메뉴 이동 경로 (그룹 메뉴는 null)
    menuPath: string | null;

    // 메뉴 아이콘 이름
    menuIcon: string | null;

    // 메뉴 정렬 순서
    sortOrder: number;

    // 하위 메뉴 목록
    children: SidebarMenu[];
}