import type { ComponentType } from "react";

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