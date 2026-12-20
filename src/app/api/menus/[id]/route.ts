import { NextResponse } from "next/server";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    getMenu,
    updateMenu,
    MenuServiceError,
} from "@/features/menus/service";

import {
    handleMenuApiError,
} from "@/features/menus/api-error";

import {
    publishPermissionChangedEvent,
} from "@/lib/events/event-bus";

import type {
    UpdateMenuInput,
} from "@/features/menus/types";

import { withRequestLogging } from "@/lib/logging/request-logger";

/**
 * 메뉴 상세 API 경로 파라미터
 */
interface MenuRouteContext {
    params: Promise<{
        id: string;
    }>;
}

/**
 * 메뉴 수정 요청 허용 필드
 *
 * 메뉴 코드는 수정할 수 없습니다.
 */
const UPDATE_MENU_FIELDS = new Set([
    "parentMenuId",
    "menuName",
    "menuPath",
    "menuIcon",
    "sortOrder",
    "useYn",
]);

/**
 * URL 메뉴 ID 유효성 검사
 */
async function parseMenuId(
    context: MenuRouteContext
): Promise<number> {

    const { id } = await context.params;

    if (!/^[1-9]\d*$/.test(id)) {
        throw new MenuServiceError(
            "INVALID_MENU_ID",
            400,
            "메뉴 ID가 올바르지 않습니다."
        );
    }

    const menuId = Number(id);

    if (
        !Number.isSafeInteger(menuId) ||
        menuId <= 0 ||
        menuId > 2147483647
    ) {
        throw new MenuServiceError(
            "INVALID_MENU_ID",
            400,
            "메뉴 ID가 올바르지 않습니다."
        );
    }

    return menuId;
}

/**
 * 메뉴 상세 조회 API
 *
 * GET /api/menus/[id]
 *
 * - SYS_MENU_READ 권한 필요
 */
async function handleGET(
    _request: Request,
    context: MenuRouteContext
) {

    try {

        const auth =
            await requirePermission("SYS_MENU_READ");

        if (!auth.success) {
            return auth.response;
        }

        const menuId =
            await parseMenuId(context);

        const menu =
            await getMenu(menuId);

        return NextResponse.json(
            {
                success: true,
                data: menu,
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
            "메뉴 상세 조회에 실패했습니다."
        );
    }
}

/**
 * 메뉴 정보 및 상태 수정 API
 *
 * PUT /api/menus/[id]
 *
 * - SYS_MENU_READ 권한 필요
 * - 정보 변경 시 SYS_MENU_UPDATE 권한 필요
 * - 상태 변경 시 SYS_MENU_UPDATE_STATUS 권한 필요
 * - 실제 변경된 항목을 기준으로 Service에서 검증
 * - 실제 메뉴 변경 여부 확인
 * - 트랜잭션 완료 이후 실시간 권한 변경 이벤트 발행
 * - 전체 로그인 사용자 권한 및 메뉴 정보 갱신
 * - 기존 API 응답 구조 유지
 */
async function handlePUT(
    request: Request,
    context: MenuRouteContext
) {

    try {

        /**
         * 공통 인증 및 조회 권한 검사
         */
        const auth =
            await requirePermission("SYS_MENU_READ");

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 메뉴 수정 관련 권한 확인
         */
        const permissions =
            auth.effectivePermissions.permissions;

        const canUpdate =
            permissions.includes("SYS_MENU_UPDATE");

        const canUpdateStatus =
            permissions.includes(
                "SYS_MENU_UPDATE_STATUS"
            );

        if (!canUpdate && !canUpdateStatus) {
            throw new MenuServiceError(
                "MENU_UPDATE_FORBIDDEN",
                403,
                "메뉴 수정 권한이 없습니다."
            );
        }

        /**
         * 메뉴 ID 확인
         */
        const menuId =
            await parseMenuId(context);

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
                "메뉴 수정 요청 데이터가 올바르지 않습니다."
            );
        }

        const data =
            body as Record<string, unknown>;

        /**
         * 메뉴 코드 변경 요청 차단
         */
        if (
            Object.prototype.hasOwnProperty.call(
                data,
                "menuCode"
            ) ||
            Object.prototype.hasOwnProperty.call(
                data,
                "menu_code"
            )
        ) {
            throw new MenuServiceError(
                "MENU_CODE_IMMUTABLE",
                400,
                "메뉴 코드는 변경할 수 없습니다."
            );
        }

        /**
         * 허용하지 않은 수정 항목 차단
         */
        if (
            Object.keys(data).some(
                (key) =>
                    !UPDATE_MENU_FIELDS.has(key)
            )
        ) {
            throw new MenuServiceError(
                "INVALID_REQUEST_FIELD",
                400,
                "수정할 수 없는 항목이 포함되어 있습니다."
            );
        }

        /**
         * 수정 요청 데이터 확인
         */
        if (Object.keys(data).length === 0) {
            throw new MenuServiceError(
                "EMPTY_MENU_UPDATE",
                400,
                "수정할 항목이 없습니다."
            );
        }

        const input: UpdateMenuInput = {};

        /**
         * 상위 메뉴 변경
         */
        if (data.parentMenuId !== undefined) {

            if (
                data.parentMenuId !== null &&
                typeof data.parentMenuId !== "number"
            ) {
                throw new MenuServiceError(
                    "INVALID_PARENT_MENU_ID",
                    400,
                    "상위 메뉴 ID가 올바르지 않습니다."
                );
            }

            input.parentMenuId =
                data.parentMenuId;
        }

        /**
         * 메뉴명 변경
         */
        if (data.menuName !== undefined) {

            if (
                typeof data.menuName !== "string"
            ) {
                throw new MenuServiceError(
                    "INVALID_MENU_NAME",
                    400,
                    "메뉴명이 올바르지 않습니다."
                );
            }

            input.menuName = data.menuName;
        }

        /**
         * 메뉴 경로 변경
         */
        if (data.menuPath !== undefined) {

            if (
                data.menuPath !== null &&
                typeof data.menuPath !== "string"
            ) {
                throw new MenuServiceError(
                    "INVALID_MENU_PATH",
                    400,
                    "메뉴 경로가 올바르지 않습니다."
                );
            }

            input.menuPath = data.menuPath;
        }

        /**
         * 메뉴 아이콘 변경
         */
        if (data.menuIcon !== undefined) {

            if (
                data.menuIcon !== null &&
                typeof data.menuIcon !== "string"
            ) {
                throw new MenuServiceError(
                    "INVALID_MENU_ICON",
                    400,
                    "메뉴 아이콘이 올바르지 않습니다."
                );
            }

            input.menuIcon = data.menuIcon;
        }

        /**
         * 정렬 순서 변경
         */
        if (data.sortOrder !== undefined) {

            if (
                typeof data.sortOrder !== "number"
            ) {
                throw new MenuServiceError(
                    "INVALID_SORT_ORDER",
                    400,
                    "정렬 순서가 올바르지 않습니다."
                );
            }

            input.sortOrder = data.sortOrder;
        }

        /**
         * 메뉴 사용 상태 변경
         */
        if (data.useYn !== undefined) {

            if (
                data.useYn !== "Y" &&
                data.useYn !== "N"
            ) {
                throw new MenuServiceError(
                    "INVALID_MENU_STATUS",
                    400,
                    "메뉴 사용 상태가 올바르지 않습니다."
                );
            }

            input.useYn = data.useYn;
        }

        /**
         * 메뉴 수정 Service 호출
         *
         * - 요청자 권한 재검증
         * - 실제 변경 항목별 권한 검사
         * - 시스템 메뉴 보호
         * - 중복 및 순환 참조 검사
         * - 트랜잭션 기반 수정
         * - 수정된 메뉴 정보 및 실제 변경 여부 반환
         *
         * Service 내부에서 메뉴 수정 작업을
         * 하나의 트랜잭션으로 처리합니다.
         *
         * 트랜잭션이 정상적으로 완료된 이후
         * 수정된 메뉴 정보와 실제 변경 여부를 반환합니다.
         *
         * 구조 분해 할당을 사용하여
         * 클라이언트 응답에 필요한 메뉴 정보와
         * 실시간 이벤트 발행에 필요한 변경 여부를
         * 각각 분리합니다.
         */
        const {
            menu,
            isChanged,
        } = await updateMenu(
            auth.user.userId,
            menuId,
            input
        );

        /**
         * 실시간 권한 변경 이벤트 발행
         *
         * 실제 메뉴 변경이 발생한 경우에만
         * Redis Pub/Sub 이벤트를 발행합니다.
         *
         * 실시간 갱신 대상 변경 항목:
         *
         * - 상위 메뉴 변경
         * - 메뉴명 변경
         * - 메뉴 경로 변경
         * - 메뉴 아이콘 변경
         * - 정렬 순서 변경
         * - 메뉴 활성화 및 비활성화
         *
         * 메뉴 변경은 해당 메뉴뿐만 아니라
         * 상위 및 하위 메뉴 계층과 사용자별
         * 메뉴 접근 권한에도 영향을 줄 수 있습니다.
         *
         * 따라서 개별 영향 사용자 ID를 조회하지 않고
         * 전체 로그인 사용자를 대상으로
         * 권한 변경 이벤트를 발행합니다.
         *
         * 이벤트를 수신한 사용자는 AuthProvider를 통해
         * 자신의 최신 유효 권한 및 메뉴 정보를
         * 서버에서 다시 조회합니다.
         *
         * 실제 변경사항이 없는 경우에는
         * 불필요한 이벤트 발행 및 사용자 정보
         * 재조회를 수행하지 않습니다.
         *
         * DB 트랜잭션 완료 이후 이벤트를 발행하여
         * 롤백된 메뉴 변경사항이 사용자에게
         * 전달되는 것을 방지합니다.
         *
         * Redis 이벤트 발행 실패는 공통 이벤트
         * 발행 함수 내부에서 처리하므로
         * 정상적으로 완료된 DB 수정 결과에는
         * 영향을 주지 않습니다.
         */
        if (isChanged) {
            await publishPermissionChangedEvent({
                scope: "ALL",
            });
        }

        /**
         * 메뉴 수정 결과 반환
         *
         * isChanged는 실시간 이벤트 발행에 사용되는
         * 서버 내부 정보이므로 클라이언트 응답에
         * 포함하지 않습니다.
         *
         * 기존 클라이언트와의 호환성을 위해
         * 수정된 메뉴 정보만 data에 반환합니다.
         *
         * Cache-Control: no-store 설정을 유지하여
         * 메뉴 수정 응답이 캐시되지 않도록 합니다.
         */
        return NextResponse.json(
            {
                success: true,
                data: menu,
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
            "메뉴 수정에 실패했습니다."
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/menus/[id]",
    handleGET
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/menus/[id]",
    handlePUT
);
