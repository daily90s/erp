import { NextResponse } from "next/server";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    getMenus,
    createMenu,
    MenuServiceError,
} from "@/features/menus/service";

import {
    handleMenuApiError,
} from "@/features/menus/api-error";

import {
    publishPermissionChangedEvent,
} from "@/lib/events/event-bus";

import type {
    CreateMenuInput,
} from "@/features/menus/types";

import { withRequestLogging } from "@/lib/logging/request-logger";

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
async function handleGET() {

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
 * - 트랜잭션 완료 이후 실시간 권한 변경 이벤트 발행
 * - 전체 로그인 사용자 권한 및 메뉴 정보 갱신
 * - 기존 API 응답 구조 유지
 */
async function handlePOST(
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
         *
         * Service 내부에서 다음 작업을
         * 하나의 트랜잭션으로 처리합니다.
         *
         * - 권한 및 메뉴 변경 작업 직렬화
         * - 요청자 계정 및 유효 권한 재검증
         * - 메뉴 등록 항목 유효성 검사
         * - 시스템 보호 메뉴 코드 검사
         * - 상위 메뉴 및 중복 데이터 검사
         * - 신규 메뉴 등록
         * - 등록된 메뉴 상세 정보 조회
         *
         * 트랜잭션이 정상적으로 완료된 이후
         * 등록된 메뉴 정보를 반환합니다.
         *
         * 상세 권한 및 역할 매핑은
         * 메뉴 등록 과정에서 자동 생성하지 않습니다.
         */
        const menu = await createMenu(
            auth.user.userId,
            input
        );

        /**
         * 실시간 권한 변경 이벤트 발행
         *
         * 신규 메뉴 등록으로 전체 메뉴 구성 및
         * 사용자별 메뉴 조회 결과가 변경될 수 있으므로
         * 전체 로그인 사용자를 대상으로
         * Redis Pub/Sub 이벤트를 발행합니다.
         *
         * 메뉴 수정과 달리 메뉴 등록은
         * 트랜잭션이 정상적으로 완료되면
         * 신규 데이터가 생성된 것이므로
         * 별도의 실제 변경 여부 검사가 필요하지 않습니다.
         *
         * 이벤트를 수신한 사용자는 AuthProvider를 통해
         * 자신의 최신 유효 권한 및 메뉴 정보를
         * 서버에서 다시 조회합니다.
         *
         * 신규 메뉴가 등록되었다고 해서
         * 모든 사용자에게 해당 메뉴의 접근 권한이
         * 자동으로 부여되는 것은 아닙니다.
         *
         * 기존 역할별 메뉴 매핑, 상세 권한 및
         * 메뉴 사용 상태에 따라 접근 가능 여부가
         * 결정됩니다.
         *
         * DB 트랜잭션 완료 이후 이벤트를 발행하여
         * 롤백된 메뉴 등록 정보가 사용자에게
         * 전달되는 것을 방지합니다.
         *
         * Redis 이벤트 발행 실패는 공통 이벤트
         * 발행 함수 내부에서 처리하므로
         * 정상적으로 완료된 DB 등록 결과에는
         * 영향을 주지 않습니다.
         */
        await publishPermissionChangedEvent({
            scope: "ALL",
        });

        /**
         * 메뉴 등록 결과 반환
         *
         * 기존 클라이언트와의 호환성을 위해
         * 등록된 메뉴 정보 및 HTTP 201 상태 코드를
         * 그대로 유지합니다.
         *
         * Cache-Control: no-store 설정을 유지하여
         * 메뉴 등록 응답이 캐시되지 않도록 합니다.
         */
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

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/menus",
    handleGET
);

export const POST = withRequestLogging(
    "POST",
    "/api/menus",
    handlePOST
);
