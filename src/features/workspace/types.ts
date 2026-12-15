/**
 * 업무 탭 유형
 *
 * HOME    : 대시보드
 * MENU    : 일반 업무 메뉴
 * PROFILE : 로그인 사용자 내 정보
 */
export type WorkspaceTabType =
    | "HOME"
    | "MENU"
    | "PROFILE";


/**
 * 업무 탭별 전달 파라미터
 *
 * 화면 간 이동 시 전달되는 파라미터를
 * 업무 탭별로 독립적으로 관리합니다.
 */
export type WorkspaceTabParams =
    Readonly<Record<string, string>>;


/**
 * 업무 탭 정보
 */
export interface WorkspaceTab {

    // 업무 탭 고유 식별자
    tabId: string;

    // 업무 탭 유형
    type: WorkspaceTabType;

    // 메뉴 ID
    menuId: number | null;

    // 메뉴 코드
    menuCode: string | null;

    // 업무 탭 표시 명칭
    title: string;

    // 업무 화면 경로
    pathname: string;

    // 업무 탭별 전달 파라미터
    params: WorkspaceTabParams;

    // 고정 탭 여부
    isPinned: boolean;
}


/**
 * 업무 탭 작업 상태
 *
 * 화면 자체의 입력값이나 조회 결과는
 * 각 업무 화면에서 관리합니다.
 *
 * 공통 업무 탭 모듈에서는 종료 정책에
 * 필요한 상태만 관리합니다.
 */
export interface WorkspaceTabStatus {

    // 저장되지 않은 변경사항 존재 여부
    isDirty: boolean;

    // 저장 또는 변경 작업 진행 여부
    isSaving: boolean;
}


/**
 * 업무 탭 열기 요청
 */
export interface WorkspaceOpenRequest {

    // 업무 화면 경로
    pathname: string;

    // 전달 파라미터
    params?: WorkspaceTabParams;
}


/**
 * 업무 탭 전체 관리 상태
 */
export interface WorkspaceState {

    // 현재 열려 있는 업무 탭 목록
    tabs: WorkspaceTab[];

    // 현재 활성화된 업무 탭 식별자
    activeTabId: string | null;

    // 업무 탭별 작업 상태
    tabStatuses: Record<string, WorkspaceTabStatus>;
}