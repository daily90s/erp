import CommonCodesPage from "@/app/(main)/common-codes/page";
import { createElement, type ComponentType, type ReactElement } from "react";

import HomePage from "@/app/(main)/page";
import SchedulesPage from "@/app/(main)/schedules/page";
import EmployeesPage from "@/app/(main)/employees/page";
import DepartmentsPage from "@/app/(main)/departments/page";
import UsersPage from "@/app/(main)/users/page";
import AccountManagementPage from "@/app/(main)/account-management/page";
import MenusPage from "@/app/(main)/menus/page";
import RoleMenusPage from "@/app/(main)/role-menus/page";
import RolesPage from "@/app/(main)/roles/page";
import RolePermissionsPage from "@/app/(main)/role-permissions/page";
import UserRolesPage from "@/app/(main)/user-roles/page";
import UserPermissionsPage from "@/app/(main)/user-permissions/page";
import ProfilePage from "@/app/(main)/profile/page";
import LogsPage from "@/app/(main)/logs/page";
import { normalizeWorkspacePath } from "./policy";


/**
 * 업무 화면 Registry
 *
 * 업무 화면 경로와 실제 화면 컴포넌트를 연결합니다.
 *
 * Registry는 화면 렌더링을 위한 용도로만 사용하며,
 * 메뉴 접근 권한 및 상세 권한을 판단하지 않습니다.
 */
const WORKSPACE_PAGE_REGISTRY:
    Readonly<Record<string, ComponentType>> = Object.freeze({

    "/": HomePage,

    "/schedules": SchedulesPage,

    "/employees": EmployeesPage,

    "/departments": DepartmentsPage,

    "/users": UsersPage,

    "/account-management": AccountManagementPage,

    "/menus": MenusPage,
    // 업무 탭 내부에서 공통코드 관리 화면 제공
    "/common-codes": CommonCodesPage,
    // 시스템 로그 관리 업무 탭
    "/logs": LogsPage,

    "/role-menus": RoleMenusPage,

    "/roles": RolesPage,

    "/role-permissions": RolePermissionsPage,

    "/user-roles": UserRolesPage,

    "/user-permissions": UserPermissionsPage,

    "/profile": ProfilePage,

});


/**
 * 업무 화면 등록 여부 확인
 */
export function hasWorkspacePage(
    pathname: string,
): boolean {

    const normalizedPath =
        normalizeWorkspacePath(pathname);

    return Object.prototype.hasOwnProperty.call(
        WORKSPACE_PAGE_REGISTRY,
        normalizedPath,
    );
}


/**
 * 업무 화면 컴포넌트 조회
 *
 * 등록되지 않은 경로는 null을 반환합니다.
 */
export function getWorkspacePage(
    pathname: string,
): ComponentType | null {

    const normalizedPath =
        normalizeWorkspacePath(pathname);

    if (!hasWorkspacePage(normalizedPath)) {
        return null;
    }

    return WORKSPACE_PAGE_REGISTRY[normalizedPath];
}

/**
 * 등록된 업무 화면을 React 요소로 생성한다.
 *
 * 경로에 연결된 모듈 수준 컴포넌트의 동일성을 유지하며,
 * 탭 렌더링 안에서 새로운 컴포넌트를 선언하지 않는다.
 * 권한 검사 및 탭의 생명주기 관리는 호출자가 담당한다.
 */
export function renderWorkspacePage(pathname: string): ReactElement | null {
    const Page = getWorkspacePage(pathname);
    return Page ? createElement(Page) : null;
}
