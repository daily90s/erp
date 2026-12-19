import type { EffectivePermissions } from "./service";

/**
 * 유효 권한 캐시 저장 형식
 *
 * 캐시 키 외에도 사용자 ID와 DB 권한 버전을 값에 저장하여
 * 잘못 연결된 사용자 또는 버전의 데이터를 구분합니다.
 */
export interface EffectivePermissionsCacheEntry {
    userId: number;
    version: string;
    permissions: EffectivePermissions;
}

/** JSON에서 읽은 객체의 기본 형식 검증 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
    );
}

/** 정의된 필드만 포함되어 있는지 확인 */
function hasExactFields(
    value: Record<string, unknown>,
    fields: readonly string[]
): boolean {
    return (
        Object.keys(value).length === fields.length &&
        fields.every((field) =>
            Object.prototype.hasOwnProperty.call(value, field)
        )
    );
}

/** DB 컬럼 크기와 중복 여부를 기준으로 코드 목록을 검증합니다. */
function isCodeList(value: unknown, maxLength: number): value is string[] {
    return (
        Array.isArray(value) &&
        value.every((code: unknown) =>
            typeof code === "string" &&
            code.length > 0 &&
            code.length <= maxLength
        ) &&
        new Set(value).size === value.length
    );
}

/** 문자열 또는 null을 허용하는 메뉴 속성 검증 */
function isNullableString(value: unknown, maxLength: number): boolean {
    return (
        value === null ||
        (typeof value === "string" && value.length <= maxLength)
    );
}

/**
 * 사이드바 메뉴 전체 계층 검증
 *
 * - 메뉴 ID 및 코드 중복 방지
 * - 메뉴별 필수 속성 및 자식 메뉴 목록 확인
 * - 이동 경로가 있는 메뉴와 접근 가능 메뉴 목록의 일치 확인
 * - 스택을 이용하여 깊은 계층 및 순환 참조에 대응
 */
function isSidebarMenuTree(
    value: unknown,
    menuCodes: readonly string[]
): boolean {

    if (!Array.isArray(value)) {
        return false;
    }

    const pending: unknown[] = [...value];
    const accessibleCodes = new Set(menuCodes);
    const screenCodes = new Set<string>();
    const seenIds = new Set<number>();
    const seenCodes = new Set<string>();

    while (pending.length > 0) {
        const menu = pending.pop();

        if (
            !isRecord(menu) ||
            !hasExactFields(menu, [
                "menuId", "menuCode", "menuName", "menuPath",
                "menuIcon", "sortOrder", "children",
            ]) ||
            typeof menu.menuId !== "number" ||
            !Number.isSafeInteger(menu.menuId) ||
            menu.menuId <= 0 ||
            typeof menu.menuCode !== "string" ||
            menu.menuCode.length === 0 ||
            menu.menuCode.length > 50 ||
            typeof menu.menuName !== "string" ||
            menu.menuName.length > 100 ||
            !isNullableString(menu.menuIcon, 100) ||
            typeof menu.sortOrder !== "number" ||
            !Number.isSafeInteger(menu.sortOrder) ||
            !Array.isArray(menu.children) ||
            seenIds.has(menu.menuId) ||
            seenCodes.has(menu.menuCode)
        ) {
            return false;
        }

        seenIds.add(menu.menuId);
        seenCodes.add(menu.menuCode);

        if (menu.menuPath !== null) {
            if (
                typeof menu.menuPath !== "string" ||
                menu.menuPath.length > 255 ||
                !menu.menuPath.startsWith("/") ||
                menu.menuPath.startsWith("//") ||
                menu.menuPath.includes("\\") ||
                !accessibleCodes.has(menu.menuCode)
            ) {
                return false;
            }

            screenCodes.add(menu.menuCode);
        }

        // 접근 가능한 화면 메뉴와 상위 그룹 메뉴를 구분합니다.
        for (const child of menu.children) {
            pending.push(child);
        }
    }

    return screenCodes.size === accessibleCodes.size;
}

/**
 * 기존 유효 권한 반환 구조 검증
 *
 * 기본 조회 권한은 메뉴 접근 권한과 별도로 산출되므로
 * 상세 기능 권한 목록의 부분집합이라고 가정하지 않습니다.
 * 시스템 관리 부서의 접근 권한 역시 ADMIN 역할과 독립적입니다.
 */
export function isEffectivePermissions(
    value: unknown
): value is EffectivePermissions {

    return (
        isRecord(value) &&
        hasExactFields(value, [
            "canAccessSystemManagement",
            "roles",
            "menus",
            "permissions",
            "basicReadPermissions",
            "sidebarMenus",
        ]) &&
        typeof value.canAccessSystemManagement === "boolean" &&
        isCodeList(value.roles, 50) &&
        isCodeList(value.menus, 50) &&
        isCodeList(value.permissions, 100) &&
        isCodeList(value.basicReadPermissions, 100) &&
        isSidebarMenuTree(value.sidebarMenus, value.menus)
    );
}

/**
 * 캐시 소유 사용자와 권한 버전 검증
 *
 * 캐시 형식 검증은 저장 오류를 탐지하기 위한 목적으로 사용합니다.
 * DB 권한 버전 확인 및 Redis 접근 보호를 대체하지 않습니다.
 */
export function isEffectivePermissionsCacheEntry(
    value: unknown,
    userId: number,
    version: bigint
): value is EffectivePermissionsCacheEntry {

    return (
        isRecord(value) &&
        hasExactFields(value, ["userId", "version", "permissions"]) &&
        value.userId === userId &&
        value.version === version.toString() &&
        isEffectivePermissions(value.permissions)
    );
}
