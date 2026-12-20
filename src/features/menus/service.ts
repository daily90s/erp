import { incrementAuthCacheVersion } from "@/lib/redis/cache-version";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";

import type { Prisma } from "@/generated/prisma/client";

import {
    getEffectivePermissions,
} from "@/features/permissions/effective/service";

import {
    PROTECTED_MENU_CODES,
    getProtectedMenuIds,
    isMenuAvailable,
    isSystemManagementMenu,
} from "@/features/menus/policy";

import {
    isValidMenuIcon,
} from "@/lib/menus/icons";

import type {
    Menu,
    CreateMenuInput,
    UpdateMenuInput,
} from "@/features/menus/types";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 메뉴 관리 오류
 */
export class MenuServiceError extends Error {

    constructor(
        public readonly code: string,
        public readonly status: number,
        message: string
    ) {
        super(message);
        this.name = "MenuServiceError";
    }
}

/**
 * 메뉴 조회 공통 필드
 */
const MENU_SELECT = {
    menu_id: true,
    parent_menu_id: true,
    menu_code: true,
    menu_name: true,
    menu_path: true,
    menu_icon: true,
    sort_order: true,
    use_yn: true,
} as const;

/**
 * 메뉴 변경 트랜잭션 설정
 */
const TRANSACTION_OPTIONS = {
    maxWait: 10_000,
    timeout: 30_000,
};

/**
 * 실제 구현된 업무 페이지와 메뉴 코드 연결
 *
 * 다른 메뉴 코드에 기존 업무 페이지 경로를
 * 등록하여 접근 권한을 우회하는 행위 방지
 *
 * 메뉴 자동 등록용 Registry가 아닌
 * 업무 페이지의 보안 경계 정의입니다.
 *
 * 신규 업무 페이지 개발 시:
 * - 현재 SYS 메뉴 체계에 맞는 초기화 스크립트에 메뉴 및 상세 권한 정의 추가
 * - IMPLEMENTED_PAGE_CODES에 페이지 경로와 메뉴 코드 매핑 추가
 *
 * 매핑에 등록되지 않은 경로는 메뉴 등록 및 수정이 가능하지만,
 * 실제 업무 페이지와 메뉴 코드의 일치 여부를 검증하지 않습니다.
 *
 * 따라서 신규 업무 페이지 개발 시 반드시 매핑을 추가해야 합니다.
 *
 * 기존 DB 기반 RBAC 메뉴 접근 제어 및 API 상세 권한 검사는
 * 해당 매핑의 등록 여부와 관계없이 수행됩니다.
 */
const IMPLEMENTED_PAGE_CODES =
    new Map<string, string>([
        ["/", "DASHBOARD"],
        ["/schedules", "SCHEDULE"],
        ["/employees", "HR_EMPLOYEE"],
        ["/departments", "ORG_DEPARTMENT"],
        ["/users", "SYS_USER"],
        ["/user-roles", "SYS_PERMISSION_USER"],
        ["/roles", "SYS_PERMISSION_BUSINESS"],
        ["/menus", "SYS_MENU"],
        // 공통코드 관리 화면의 고정 메뉴 경로
        ["/common-codes", "SYS_COMMON_CODE"],
        // 시스템 로그 관리 화면의 고정 메뉴 경로
        ["/logs", "SYS_LOG"],
        ["/role-menus", "SYS_MENU_ACCESS"],
        ["/role-permissions", "SYS_PERMISSION_DETAIL"],
        ["/user-permissions", "SYS_PERMISSION_OVERRIDE"],
        ["/account-management", "SYS_ACCOUNT"],
    ]);

/**
 * 메뉴 등록이 불가능한 공개 및 내부 경로
 */
const RESERVED_PATHS = [
    "/login",
    "/register",
    "/terms",
    "/api",
    "/_next",
    "/favicon.ico",
    "/file.svg",
    "/globe.svg",
    "/next.svg",
    "/vercel.svg",
    "/window.svg",
];

/**
 * 메뉴 ID 유효성 검사
 */
function isValidMenuId(
    menuId: unknown
): menuId is number {

    return (
        typeof menuId === "number" &&
        Number.isSafeInteger(menuId) &&
        menuId > 0 &&
        menuId <= 2147483647
    );
}

/**
 * 메뉴 코드 유효성 검사
 */
function validateMenuCode(
    value: unknown
): string {

    if (typeof value !== "string") {
        throw new MenuServiceError(
            "INVALID_MENU_CODE",
            400,
            "메뉴 코드를 입력해 주세요."
        );
    }

    const menuCode = value.trim();

    if (
        menuCode.length === 0 ||
        menuCode.length > 50 ||
        !/^[A-Z][A-Z0-9_]*$/.test(menuCode)
    ) {
        throw new MenuServiceError(
            "INVALID_MENU_CODE",
            400,
            "메뉴 코드는 영문 대문자, 숫자, 밑줄을 사용하여 50자 이내로 입력해 주세요."
        );
    }

    return menuCode;
}

/**
 * 메뉴명 유효성 검사
 */
function validateMenuName(
    value: unknown
): string {

    if (typeof value !== "string") {
        throw new MenuServiceError(
            "INVALID_MENU_NAME",
            400,
            "메뉴명을 입력해 주세요."
        );
    }

    const menuName = value.trim();

    if (
        menuName.length === 0 ||
        menuName.length > 100
    ) {
        throw new MenuServiceError(
            "INVALID_MENU_NAME",
            400,
            "메뉴명은 1자 이상 100자 이내로 입력해 주세요."
        );
    }

    return menuName;
}

/**
 * 메뉴 경로 유효성 검사
 *
 * - null: 메뉴 그룹
 * - 문자열: 업무 화면 경로
 * - 외부 URL 등록 금지
 * - Query String 및 Fragment 등록 금지
 * - 공개 및 내부 경로 등록 금지
 * - 기존 업무 페이지의 메뉴 코드 변경 금지
 */
function validateMenuPath(
    value: unknown,
    menuCode: string
): string | null {

    if (value === null) {
        return null;
    }

    if (typeof value !== "string") {
        throw new MenuServiceError(
            "INVALID_MENU_PATH",
            400,
            "메뉴 경로가 올바르지 않습니다."
        );
    }

    const menuPath =
        value.trim().replace(/\/+$/, "") ||
        (value.trim() === "/" ? "/" : "");

    if (menuPath === "") {
        return null;
    }

    if (
        menuPath.length > 255 ||
        !/^\/(?:[a-z0-9_-]+(?:\/[a-z0-9_-]+)*)?$/.test(
            menuPath
        )
    ) {
        throw new MenuServiceError(
            "INVALID_MENU_PATH",
            400,
            "메뉴 경로는 /로 시작하는 내부 업무 페이지 경로만 입력할 수 있습니다."
        );
    }

    const isReservedPath =
        RESERVED_PATHS.some(
            (reservedPath) =>
                menuPath === reservedPath ||
                menuPath.startsWith(
                    `${reservedPath}/`
                )
        );

    if (isReservedPath) {
        throw new MenuServiceError(
            "RESERVED_MENU_PATH",
            400,
            "공개 페이지 또는 시스템 내부 경로는 등록할 수 없습니다."
        );
    }

    const implementedMenuCode =
        IMPLEMENTED_PAGE_CODES.get(menuPath);

    if (
        implementedMenuCode &&
        implementedMenuCode !== menuCode
    ) {
        throw new MenuServiceError(
            "MENU_PATH_CODE_MISMATCH",
            409,
            "해당 업무 페이지는 다른 메뉴 코드에 연결되어 있습니다."
        );
    }

    return menuPath;
}

/**
 * 메뉴 아이콘 유효성 검사
 */
function validateMenuIcon(
    value: unknown
): string | null {

    if (value === null) {
        return null;
    }

    if (typeof value !== "string") {
        throw new MenuServiceError(
            "INVALID_MENU_ICON",
            400,
            "메뉴 아이콘이 올바르지 않습니다."
        );
    }

    const menuIcon = value.trim() || null;

    if (!isValidMenuIcon(menuIcon)) {
        throw new MenuServiceError(
            "INVALID_MENU_ICON",
            400,
            "등록할 수 없는 메뉴 아이콘입니다."
        );
    }

    return menuIcon;
}

/**
 * 정렬 순서 유효성 검사
 */
function validateSortOrder(
    value: unknown
): number {

    if (
        typeof value !== "number" ||
        !Number.isSafeInteger(value) ||
        value < 0 ||
        value > 2147483647
    ) {
        throw new MenuServiceError(
            "INVALID_SORT_ORDER",
            400,
            "정렬 순서는 0 이상의 정수로 입력해 주세요."
        );
    }

    return value;
}

/**
 * 메뉴 사용 상태 유효성 검사
 */
function validateUseYn(
    value: unknown
): "Y" | "N" {

    if (value !== "Y" && value !== "N") {
        throw new MenuServiceError(
            "INVALID_MENU_STATUS",
            400,
            "메뉴 사용 상태가 올바르지 않습니다."
        );
    }

    return value;
}

/**
 * 상위 메뉴 ID 유효성 검사
 */
function validateParentMenuId(
    value: unknown
): number | null {

    if (value === null) {
        return null;
    }

    if (!isValidMenuId(value)) {
        throw new MenuServiceError(
            "INVALID_PARENT_MENU_ID",
            400,
            "상위 메뉴 ID가 올바르지 않습니다."
        );
    }

    return value;
}

/**
 * 메뉴 변경 요청자 권한 재검증
 *
 * 반드시 공통 DB Lock 획득 이후 호출합니다.
 */
async function validateRequester(
    tx: Prisma.TransactionClient,
    currentUserId: number,
    requiredPermissions: string[]
) {

    const requester = await tx.users.findUnique({
        where: {
            user_id: currentUserId,
        },
        select: {
            is_active: true,
            employee_id: true,
        },
    });

    if (!requester || !requester.is_active) {
        throw new MenuServiceError(
            "REQUESTER_INACTIVE",
            401,
            "유효하지 않은 사용자입니다."
        );
    }

    const effectivePermissions =
        await getEffectivePermissions(
            currentUserId,
            tx
        );

    const permissions =
        effectivePermissions.permissions;

    if (!permissions.includes("SYS_MENU_READ")) {
        throw new MenuServiceError(
            "MENU_READ_FORBIDDEN",
            403,
            "메뉴 관리 조회 권한이 없습니다."
        );
    }

    if (
        !requiredPermissions.every(
            (permissionCode) =>
                permissions.includes(
                    permissionCode
                )
        )
    ) {
        throw new MenuServiceError(
            "MENU_ACTION_FORBIDDEN",
            403,
            "해당 메뉴 관리 기능을 실행할 권한이 없습니다."
        );
    }

    return {
        permissions,
        employeeId: requester.employee_id,
    };
}

/**
 * 전체 메뉴 조회
 */
async function findAllMenus(
    db: Prisma.TransactionClient = prisma
) {

    return db.menus.findMany({
        select: MENU_SELECT,
        orderBy: [
            { sort_order: "asc" },
            { menu_id: "asc" },
        ],
    });
}

/**
 * 메뉴 관리 응답 데이터 구성
 *
 * - 시스템 보호 대상 여부
 * - 상위 메뉴 상태를 반영한 사용 가능 여부
 */
async function getMenuManagementData(
    db: Prisma.TransactionClient = prisma
): Promise<Menu[]> {

    const menus = await findAllMenus(db);

    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    const protectedMenuIds =
        getProtectedMenuIds(menus);

    return menus.map((menu) => ({
        ...menu,

        use_yn: validateUseYn(menu.use_yn),

        is_protected:
            protectedMenuIds.has(menu.menu_id),

        is_available:
            isMenuAvailable(
                menu.menu_id,
                menuMap
            ),
    }));
}

/**
 * 메뉴 목록 조회
 *
 * 활성 및 비활성 메뉴를 모두 반환합니다.
 * 검색 및 트리 구성은 클라이언트에서 처리합니다.
 */
async function getMenus(): Promise<Menu[]> {

    return getMenuManagementData();
}

/**
 * 메뉴 상세 조회
 */
async function getMenu(
    menuId: number,
    db: Prisma.TransactionClient = prisma
): Promise<Menu> {

    if (!isValidMenuId(menuId)) {
        throw new MenuServiceError(
            "INVALID_MENU_ID",
            400,
            "메뉴 ID가 올바르지 않습니다."
        );
    }

    const menus =
        await getMenuManagementData(db);

    const menu = menus.find(
        (item) => item.menu_id === menuId
    );

    if (!menu) {
        throw new MenuServiceError(
            "MENU_NOT_FOUND",
            404,
            "존재하지 않는 메뉴입니다."
        );
    }

    return menu;
}

/**
 * 상위 메뉴 및 순환 참조 검사
 */
async function validateParentMenu(
    tx: Prisma.TransactionClient,
    parentMenuId: number | null,
    currentMenuId: number | null = null
): Promise<void> {

    if (parentMenuId === null) {
        return;
    }

    const menus = await findAllMenus(tx);

    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    const visited = new Set<number>();

    let currentId: number | null =
        parentMenuId;

    while (currentId !== null) {

        // 자기 자신 또는 하위 메뉴로 이동 금지
        if (currentId === currentMenuId) {
            throw new MenuServiceError(
                "MENU_CIRCULAR_REFERENCE",
                409,
                "자기 자신 또는 하위 메뉴를 상위 메뉴로 지정할 수 없습니다."
            );
        }

        // 기존 계층의 순환 참조 검사
        if (visited.has(currentId)) {
            throw new MenuServiceError(
                "INVALID_MENU_HIERARCHY",
                409,
                "메뉴 계층에 순환 참조가 존재합니다."
            );
        }

        visited.add(currentId);

        const menu = menuMap.get(currentId);

        if (!menu) {
            throw new MenuServiceError(
                "PARENT_MENU_NOT_FOUND",
                404,
                "존재하지 않는 상위 메뉴입니다."
            );
        }

        currentId = menu.parent_menu_id;
    }
}

/**
 * 메뉴 코드 중복 검사
 */
async function validateDuplicateMenuCode(
    tx: Prisma.TransactionClient,
    menuCode: string
): Promise<void> {

    const existingMenu =
        await tx.menus.findUnique({
            where: {
                menu_code: menuCode,
            },
            select: {
                menu_id: true,
            },
        });

    if (existingMenu) {
        throw new MenuServiceError(
            "DUPLICATE_MENU_CODE",
            409,
            "이미 사용 중인 메뉴 코드입니다."
        );
    }
}

/**
 * 동일 상위 메뉴 내 메뉴명 중복 검사
 *
 * 최상위 메뉴(parent_menu_id = null)도 검사합니다.
 * 비활성 메뉴도 중복 검사 대상에 포함합니다.
 */
async function validateDuplicateMenuName(
    tx: Prisma.TransactionClient,
    parentMenuId: number | null,
    menuName: string,
    currentMenuId: number | null = null
): Promise<void> {

    const existingMenu =
        await tx.menus.findFirst({
            where: {
                parent_menu_id: parentMenuId,
                menu_name: menuName,

                ...(currentMenuId !== null
                    ? {
                        menu_id: {
                            not: currentMenuId,
                        },
                    }
                    : {}),
            },
            select: {
                menu_id: true,
            },
        });

    if (existingMenu) {
        throw new MenuServiceError(
            "DUPLICATE_MENU_NAME",
            409,
            "동일한 상위 메뉴에 이미 존재하는 메뉴명입니다."
        );
    }
}

/**
 * 메뉴 경로 중복 검사
 *
 * 경로가 없는 메뉴 그룹은 검사하지 않습니다.
 */
async function validateDuplicateMenuPath(
    tx: Prisma.TransactionClient,
    menuPath: string | null,
    currentMenuId: number | null = null
): Promise<void> {

    if (menuPath === null) {
        return;
    }

    const existingMenu =
        await tx.menus.findFirst({
            where: {
                menu_path: menuPath,

                ...(currentMenuId !== null
                    ? {
                        menu_id: {
                            not: currentMenuId,
                        },
                    }
                    : {}),
            },
            select: {
                menu_id: true,
            },
        });

    if (existingMenu) {
        throw new MenuServiceError(
            "DUPLICATE_MENU_PATH",
            409,
            "이미 등록된 메뉴 경로입니다."
        );
    }
}

/**
 * 시스템 관리 메뉴의 관리 권한 검사
 *
 * - SYS 메뉴 및 모든 하위 메뉴에 동일 정책 적용
 * - 일반 사용자의 시스템 관리 메뉴 등록 및 변경 차단
 * - 기존 상세 기능 권한 및 보호 메뉴 변경 제한은 별도로 유지
 */
async function validateSystemMenuManagement(
    tx: Prisma.TransactionClient,
    currentUserId: number,
    menuId: number | null
): Promise<void> {

    if (menuId === null) {
        return;
    }

    const menus = await tx.menus.findMany({
        select: {
            menu_id: true,
            parent_menu_id: true,
            menu_code: true,
            use_yn: true,
        },
    });

    const menuMap = new Map(
        menus.map((menu) => [
            menu.menu_id,
            menu,
        ])
    );

    // 일반 메뉴는 기존 권한 검사 정책 적용
    if (!isSystemManagementMenu(menuId, menuMap)) {
        return;
    }

    // 시스템 관리 영역 접근 권한 확인
    const effectivePermissions =
        await getEffectivePermissions(
            currentUserId,
            tx
        );

    if (!effectivePermissions.canAccessSystemManagement) {
        throw new MenuServiceError(
            "ADMIN_MENU_MANAGEMENT_FORBIDDEN",
            403,
            "시스템 관리 메뉴를 관리할 권한이 없습니다."
        );
    }
}

/**
 * 메뉴 등록
 */
async function createMenu(
    currentUserId: number,
    input: CreateMenuInput
): Promise<Menu> {

    return prisma.$transaction(
        async (tx) => {

            // 권한 및 메뉴 변경 작업 직렬화
            await lockAdminRole(tx);

            // 요청자 권한 재검증
            const requester =
                await validateRequester(
                    tx,
                    currentUserId,
                    ["SYS_MENU_CREATE"]
                );

            const menuCode =
                validateMenuCode(input.menuCode);

            const menuName =
                validateMenuName(input.menuName);

            const parentMenuId =
                validateParentMenuId(
                    input.parentMenuId
                );

            const menuPath =
                validateMenuPath(
                    input.menuPath,
                    menuCode
                );

            const menuIcon =
                validateMenuIcon(input.menuIcon);

            const sortOrder =
                validateSortOrder(input.sortOrder);

            const useYn =
                validateUseYn(input.useYn);

            // 비활성 상태로 등록하는 경우
            if (
                useYn === "N" &&
                !requester.permissions.includes(
                    "SYS_MENU_UPDATE_STATUS"
                )
            ) {
                throw new MenuServiceError(
                    "MENU_STATUS_UPDATE_FORBIDDEN",
                    403,
                    "메뉴 상태 변경 권한이 없습니다."
                );
            }

            // 시스템 보호 메뉴 코드 등록 금지
            if (
                PROTECTED_MENU_CODES.has(menuCode)
            ) {
                throw new MenuServiceError(
                    "PROTECTED_MENU_CODE",
                    409,
                    "시스템 보호 메뉴 코드는 사용할 수 없습니다."
                );
            }

            await validateParentMenu(
                tx,
                parentMenuId
            );

            // 시스템 관리 메뉴 하위 등록 권한 확인
            await validateSystemMenuManagement(
                tx,
                currentUserId,
                parentMenuId
            );

            await validateDuplicateMenuCode(
                tx,
                menuCode
            );

            await validateDuplicateMenuName(
                tx,
                parentMenuId,
                menuName
            );

            await validateDuplicateMenuPath(
                tx,
                menuPath
            );

            // 메뉴 등록
            const createdMenu =
                await tx.menus.create({
                    data: {
                        parent_menu_id:
                        parentMenuId,

                        menu_code: menuCode,
                        menu_name: menuName,
                        menu_path: menuPath,
                        menu_icon: menuIcon,
                        sort_order: sortOrder,
                        use_yn: useYn,

                        create_user:
                        requester.employeeId,
                    },
                    select: {
                        menu_id: true,
                    },
                });

            // ADMIN의 자동 메뉴 접근 및 캐시된 사이드바 목록에 신규 메뉴를 반영합니다.
            await incrementAuthCacheVersion(tx, requester.employeeId);

            // 상세 권한 및 역할 매핑은 자동 생성하지 않음
            return getMenu(
                createdMenu.menu_id,
                tx
            );
        },
        TRANSACTION_OPTIONS
    );
}

/**
 * 메뉴 정보 및 사용 상태 수정
 *
 * - 메뉴 코드 수정 금지
 * - 정보 수정과 상태 변경 권한 분리
 * - 시스템 메뉴 보호
 * - 시스템 관리 메뉴 관리 권한 검사
 * - 상위 메뉴 변경 시 순환 참조 방지
 * - 실제 변경된 항목만 UPDATE
 * - 수정된 메뉴 정보 및 실제 변경 여부 반환
 * - 트랜잭션 완료 이후 실시간 이벤트 발행에 활용
 */
async function updateMenu(
    currentUserId: number,
    menuId: number,
    input: UpdateMenuInput
): Promise<{
    menu: Menu;
    isChanged: boolean;
}> {

    if (!isValidMenuId(menuId)) {
        throw new MenuServiceError(
            "INVALID_MENU_ID",
            400,
            "메뉴 ID가 올바르지 않습니다."
        );
    }

    return prisma.$transaction(
        async (tx) => {

            await lockAdminRole(tx);

            const requester =
                await validateRequester(
                    tx,
                    currentUserId,
                    []
                );

            const currentMenu =
                await getMenu(menuId, tx);

            // 시스템 관리 메뉴 수정 권한 확인
            await validateSystemMenuManagement(
                tx,
                currentUserId,
                menuId
            );

            const parentMenuId =
                input.parentMenuId !== undefined
                    ? validateParentMenuId(
                        input.parentMenuId
                    )
                    : currentMenu.parent_menu_id;

            const menuName =
                input.menuName !== undefined
                    ? validateMenuName(
                        input.menuName
                    )
                    : currentMenu.menu_name;

            const menuPath =
                input.menuPath !== undefined
                    ? validateMenuPath(
                        input.menuPath,
                        currentMenu.menu_code
                    )
                    : currentMenu.menu_path;

            const menuIcon =
                input.menuIcon !== undefined
                    ? validateMenuIcon(
                        input.menuIcon
                    )
                    : currentMenu.menu_icon;

            const sortOrder =
                input.sortOrder !== undefined
                    ? validateSortOrder(
                        input.sortOrder
                    )
                    : currentMenu.sort_order;

            const useYn =
                input.useYn !== undefined
                    ? validateUseYn(input.useYn)
                    : currentMenu.use_yn;

            /**
             * 실제 변경 여부 확인
             */
            const parentChanged =
                parentMenuId !==
                currentMenu.parent_menu_id;

            const nameChanged =
                menuName !==
                currentMenu.menu_name;

            const pathChanged =
                menuPath !==
                currentMenu.menu_path;

            const iconChanged =
                menuIcon !==
                currentMenu.menu_icon;

            const sortChanged =
                sortOrder !==
                currentMenu.sort_order;

            const statusChanged =
                useYn !==
                currentMenu.use_yn;

            const infoChanged =
                parentChanged ||
                nameChanged ||
                pathChanged ||
                iconChanged ||
                sortChanged;

            /**
             * 정보 수정 권한 확인
             */
            if (
                infoChanged &&
                !requester.permissions.includes(
                    "SYS_MENU_UPDATE"
                )
            ) {
                throw new MenuServiceError(
                    "MENU_UPDATE_FORBIDDEN",
                    403,
                    "메뉴 정보 수정 권한이 없습니다."
                );
            }

            /**
             * 상태 변경 권한 확인
             */
            if (
                statusChanged &&
                !requester.permissions.includes(
                    "SYS_MENU_UPDATE_STATUS"
                )
            ) {
                throw new MenuServiceError(
                    "MENU_STATUS_UPDATE_FORBIDDEN",
                    403,
                    "메뉴 상태 변경 권한이 없습니다."
                );
            }

            /**
             * 시스템 보호 메뉴 비활성화 금지
             */
            if (
                currentMenu.is_protected &&
                statusChanged &&
                useYn === "N"
            ) {
                throw new MenuServiceError(
                    "PROTECTED_MENU_STATUS",
                    409,
                    "시스템 보호 메뉴는 비활성화할 수 없습니다."
                );
            }

            /**
             * 시스템 보호 메뉴 및 상위 계층 이동 방지
             */
            if (
                currentMenu.is_protected &&
                parentChanged
            ) {
                throw new MenuServiceError(
                    "PROTECTED_MENU_PARENT",
                    409,
                    "시스템 보호 메뉴의 상위 메뉴는 변경할 수 없습니다."
                );
            }

            /**
             * 시스템 보호 메뉴 경로 변경 금지
             */
            if (
                PROTECTED_MENU_CODES.has(
                    currentMenu.menu_code
                ) &&
                pathChanged
            ) {
                throw new MenuServiceError(
                    "PROTECTED_MENU_PATH",
                    409,
                    "시스템 보호 메뉴의 경로는 변경할 수 없습니다."
                );
            }

            /**
             * 대시보드 경로 변경 금지
             *
             * 기존 로그인 및 권한 부족 시
             * 이동 경로(/)를 유지합니다.
             *
             * 대시보드 비활성화는 허용합니다.
             */
            if (
                currentMenu.menu_code ===
                "DASHBOARD" &&
                pathChanged
            ) {
                throw new MenuServiceError(
                    "DASHBOARD_PATH_PROTECTED",
                    409,
                    "대시보드 경로는 변경할 수 없습니다."
                );
            }

            /**
             * 변경사항이 없는 경우 UPDATE 생략
             *
             * - 기존 메뉴 정보 반환
             * - 실제 변경 여부를 false로 반환
             * - 불필요한 DB UPDATE 방지
             * - 불필요한 Redis Pub/Sub 이벤트 발행 방지
             * - 불필요한 사용자 권한 및 메뉴 재조회 방지
             */
            if (
                !infoChanged &&
                !statusChanged
            ) {
                return {
                    menu: currentMenu,
                    isChanged: false,
                };
            }

            /**
             * 상위 메뉴 변경 검사
             */
            if (parentChanged) {

                await validateParentMenu(
                    tx,
                    parentMenuId,
                    menuId
                );

                // 시스템 관리 메뉴 하위 이동 권한 확인
                await validateSystemMenuManagement(
                    tx,
                    currentUserId,
                    parentMenuId
                );
            }

            /**
             * 메뉴명 또는 상위 메뉴 변경 시
             * 동일 계층 메뉴명 중복 검사
             */
            if (
                nameChanged ||
                parentChanged
            ) {

                await validateDuplicateMenuName(
                    tx,
                    parentMenuId,
                    menuName,
                    menuId
                );
            }

            /**
             * 메뉴 경로 변경 검사
             */
            if (pathChanged) {

                await validateDuplicateMenuPath(
                    tx,
                    menuPath,
                    menuId
                );
            }

            /**
             * 실제 변경된 필드만 수정
             */
            await tx.menus.update({
                where: {
                    menu_id: menuId,
                },
                data: {

                    ...(parentChanged
                        ? {
                            parent_menu_id:
                            parentMenuId,
                        }
                        : {}),

                    ...(nameChanged
                        ? {
                            menu_name: menuName,
                        }
                        : {}),

                    ...(pathChanged
                        ? {
                            menu_path: menuPath,
                        }
                        : {}),

                    ...(iconChanged
                        ? {
                            menu_icon: menuIcon,
                        }
                        : {}),

                    ...(sortChanged
                        ? {
                            sort_order: sortOrder,
                        }
                        : {}),

                    ...(statusChanged
                        ? {
                            use_yn: useYn,
                        }
                        : {}),

                    update_user:
                    requester.employeeId,

                    update_dt: new Date(),
                },
            });

            /**
             * 기존 상세 권한 및 역할 매핑 유지
             *
             * 비활성화된 메뉴의 접근 권한은
             * 공통 권한 조회 Service에서 차단합니다.
             *
             * 메뉴 활성화 및 비활성화 또는
             * 상위 메뉴 변경에 따른 접근 가능 여부를
             * 최신 DB 정보를 기준으로 다시 산출합니다.
             */
            const updatedMenu = await getMenu(
                menuId,
                tx
            );

            // 메뉴명, 경로, 계층, 아이콘, 정렬 및 활성 상태는 캐시 대상 정보입니다.
            await incrementAuthCacheVersion(tx, requester.employeeId);

            /**
             * 메뉴 수정 결과 반환
             *
             * - 수정된 메뉴 정보 반환
             * - 실제 변경 여부를 true로 반환
             *
             * 메뉴명, 아이콘, 정렬 순서 등의 변경도
             * 사용자 사이드바에 영향을 주므로
             * 실시간 갱신 대상으로 처리합니다.
             *
             * Redis Pub/Sub 이벤트 발행은
             * DB 트랜잭션 내부에서 수행하지 않습니다.
             *
             * 트랜잭션이 정상적으로 완료된 이후
             * API에서 실제 변경 여부를 확인하여
             * 전체 로그인 사용자에게 권한 변경
             * 이벤트를 발행합니다.
             */
            return {
                menu: updatedMenu,
                isChanged: true,
            };
        },
        TRANSACTION_OPTIONS
    );
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetMenus = withServiceLogging(
    "MENUS",
    "getMenus",
    getMenus
);
export { tracedGetMenus as getMenus };

const tracedGetMenu = withServiceLogging(
    "MENUS",
    "getMenu",
    getMenu
);
export { tracedGetMenu as getMenu };

const tracedCreateMenu = withServiceLogging(
    "MENUS",
    "createMenu",
    createMenu
);
export { tracedCreateMenu as createMenu };

const tracedUpdateMenu = withServiceLogging(
    "MENUS",
    "updateMenu",
    updateMenu
);
export { tracedUpdateMenu as updateMenu };
