import { NextResponse } from "next/server";

import {
    requirePermission,
} from "@/lib/api-permission";

import {
    getMenus,
    createMenu,
    MenuServiceError,
} from "@/features/menus/service";

import {
    handleMenuApiError,
} from "@/features/menus/api-error";

import type {
    CreateMenuInput,
} from "@/features/menus/types";

/**
 * 메뉴 등록 요청 허용 필드
 */
const CREATE_MENU_FIELDS = new Set([
    "parentMenuId",
    "menuCode",
    "menuName",
    "menuPath",
    "menuIcon",
    "sortOrder",
    "useYn",
]);

/**
 * 메뉴 목록 조회 API
 *
 * GET /api/menus
 *
 * - SYS_MENU_READ 권한 필요
 * - 활성 및 비활성 메뉴 전체 조회
 * - 메뉴 계층 구성에 필요한 데이터 반환
 * - 시스템 보호 대상 여부 반환
 */
export async function GET() {

    try {

        const auth =
            await requirePermission("SYS_MENU_READ");

        if (!auth.success) {
            return auth.response;
        }

        const menus = await getMenus();

        return NextResponse.json(
            {
                success: true,
                data: menus,
            },
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        return handleMenuApiError(
            error,
            "메뉴 목록 조회에 실패했습니다."
        );
    }
}

/**
 * 메뉴 등록 API
 *
 * POST /api/menus
 *
 * - SYS_MENU_READ 권한 필요
 * - SYS_MENU_CREATE 권한 필요
 * - 비활성 등록 시 SYS_MENU_UPDATE_STATUS 권한 필요
 * - Service에서 트랜잭션 내부 권한 재검증
 */
export async function POST(
    request: Request
) {

    try {

        /**
         * 공통 인증 및 메뉴 조회 권한 검사
         */
        const auth =
            await requirePermission("SYS_MENU_READ");

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 메뉴 등록 권한 검사
         */
        if (
            !auth.effectivePermissions.permissions.includes(
                "SYS_MENU_CREATE"
            )
        ) {
            throw new MenuServiceError(
                "MENU_CREATE_FORBIDDEN",
                403,
                "메뉴 등록 권한이 없습니다."
            );
        }

        /**
         * 요청 데이터 조회
         */
        const body: unknown =
            await request.json();

        if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body)
        ) {
            throw new MenuServiceError(
                "INVALID_REQUEST_BODY",
                400,
                "메뉴 등록 요청 데이터가 올바르지 않습니다."
            );
        }

        const data =
            body as Record<string, unknown>;

        /**
         * 허용하지 않은 필드 차단
         *
         * 감사 정보 및 시스템 보호 여부 등은
         * 클라이언트에서 지정할 수 없습니다.
         */
        if (
            Object.keys(data).some(
                (key) =>
                    !CREATE_MENU_FIELDS.has(key)
            )
        ) {
            throw new MenuServiceError(
                "INVALID_REQUEST_FIELD",
                400,
                "등록할 수 없는 항목이 포함되어 있습니다."
            );
        }

        /**
         * 필수 입력값 확인
         */
        if (
            typeof data.menuCode !== "string" ||
            typeof data.menuName !== "string"
        ) {
            throw new MenuServiceError(
                "INVALID_MENU_INPUT",
                400,
                "메뉴 코드와 메뉴명을 입력해 주세요."
            );
        }

        /**
         * 기본값 적용
         *
         * 상위 메뉴: 없음
         * 메뉴 경로: 없음
         * 메뉴 아이콘: 없음
         * 정렬 순서: 0
         * 사용 여부: Y
         */
        const parentMenuId =
            data.parentMenuId === undefined
                ? null
                : data.parentMenuId;

        const menuPath =
            data.menuPath === undefined
                ? null
                : data.menuPath;

        const menuIcon =
            data.menuIcon === undefined
                ? null
                : data.menuIcon;

        const sortOrder =
            data.sortOrder === undefined
                ? 0
                : data.sortOrder;

        const useYn =
            data.useYn === undefined
                ? "Y"
                : data.useYn;

        /**
         * 요청 데이터 타입 검증
         *
         * 상세 유효성 검사는 Service에서 처리합니다.
         */
        if (
            (
                parentMenuId !== null &&
                typeof parentMenuId !== "number"
            ) ||
            (
                menuPath !== null &&
                typeof menuPath !== "string"
            ) ||
            (
                menuIcon !== null &&
                typeof menuIcon !== "string"
            ) ||
            typeof sortOrder !== "number" ||
            (
                useYn !== "Y" &&
                useYn !== "N"
            )
        ) {
            throw new MenuServiceError(
                "INVALID_MENU_INPUT",
                400,
                "메뉴 등록 항목의 형식이 올바르지 않습니다."
            );
        }

        /**
         * 비활성 상태 등록 권한 검사
         */
        if (
            useYn === "N" &&
            !auth.effectivePermissions.permissions.includes(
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
         * 메뉴 등록 요청 데이터 구성
         */
        const input: CreateMenuInput = {
            parentMenuId,
            menuCode: data.menuCode,
            menuName: data.menuName,
            menuPath,
            menuIcon,
            sortOrder,
            useYn,
        };

        /**
         * 메뉴 등록 Service 호출
         */
        const menu = await createMenu(
            auth.user.userId,
            input
        );

        return NextResponse.json(
            {
                success: true,
                data: menu,
            },
            {
                status: 201,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        return handleMenuApiError(
            error,
            "메뉴 등록에 실패했습니다."
        );
    }
}