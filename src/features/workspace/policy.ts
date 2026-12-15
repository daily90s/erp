import type {
    WorkspaceTab,
    WorkspaceTabStatus,
} from "./types";


/**
 * 최대 업무 탭 개수
 *
 * 홈 화면을 포함한 전체 업무 탭 개수입니다.
 */
export const MAX_WORKSPACE_TABS = 10;


/**
 * 홈 화면 정책
 */
export const WORKSPACE_HOME_TAB_ID = "HOME";
export const WORKSPACE_HOME_PATH = "/";
export const WORKSPACE_HOME_MENU_CODE = "DASHBOARD";


/**
 * 내 정보 화면 정책
 */
export const WORKSPACE_PROFILE_TAB_ID = "PROFILE";
export const WORKSPACE_PROFILE_PATH = "/profile";
export const WORKSPACE_PROFILE_TITLE = "내 정보";


/**
 * 업무 탭 기본 작업 상태
 */
export const DEFAULT_WORKSPACE_TAB_STATUS:
    Readonly<WorkspaceTabStatus> = Object.freeze({
    isDirty: false,
    isSaving: false,
});


/**
 * 업무 화면 경로 정규화
 *
 * 경로 마지막에 포함된 슬래시를 제거하여
 * 동일한 화면이 중복 등록되지 않도록 합니다.
 *
 * 예시:
 * /employees/ -> /employees
 * /departments/ -> /departments
 * / -> /
 */
export function normalizeWorkspacePath(
    pathname: string,
): string {

    const normalizedPath = pathname
        .trim()
        .replace(/\/+$/, "");

    return normalizedPath || "/";
}


/**
 * 홈 화면 여부 확인
 */
export function isWorkspaceHomePath(
    pathname: string,
): boolean {

    return normalizeWorkspacePath(pathname)
        === WORKSPACE_HOME_PATH;
}


/**
 * 내 정보 화면 여부 확인
 */
export function isWorkspaceProfilePath(
    pathname: string,
): boolean {

    return normalizeWorkspacePath(pathname)
        === WORKSPACE_PROFILE_PATH;
}


/**
 * 일반 업무 탭 식별자 생성
 *
 * 메뉴 코드를 기준으로 동일한 업무 화면의
 * 중복 생성을 방지합니다.
 */
export function createWorkspaceMenuTabId(
    menuCode: string,
): string {

    return `MENU:${menuCode}`;
}


/**
 * 신규 업무 탭 추가 가능 여부 확인
 */
export function canAddWorkspaceTab(
    tabCount: number,
): boolean {

    return tabCount < MAX_WORKSPACE_TABS;
}


/**
 * 업무 탭 종료 가능 여부 확인
 *
 * 고정 탭 또는 저장 작업이 진행 중인 탭은
 * 사용자가 직접 종료할 수 없습니다.
 *
 * 인증 무효화 및 접근 권한 해제에 따른
 * 강제 제거는 별도 정책으로 처리합니다.
 */
export function canCloseWorkspaceTab(
    tab: WorkspaceTab,
    status: WorkspaceTabStatus,
): boolean {

    return !tab.isPinned && !status.isSaving;
}


/**
 * 업무 탭 종료 확인 필요 여부
 *
 * 저장되지 않은 변경사항이 존재하는 경우
 * 사용자에게 종료 여부를 확인합니다.
 */
export function requiresWorkspaceCloseConfirmation(
    status: WorkspaceTabStatus,
): boolean {

    return status.isDirty;
}