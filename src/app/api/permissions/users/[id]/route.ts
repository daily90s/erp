import { NextResponse } from "next/server";

import { requirePermission } from "@/lib/permissions/api-permission";
import { publishPermissionChangedEvent } from "@/lib/events/event-bus";

import {
    getUserPermissionConfiguration,
    saveUserPermissionConfiguration,
} from "@/features/permissions/configuration/user-service";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 사용자별 예외 권한 설정 오류 처리
 *
 * GET 및 PUT 요청에서 공통 사용합니다.
 */
function handleConfigurationError(
    error: unknown,
    fallbackMessage: string
) {

    if (error instanceof Error) {

        switch (error.message) {

            case "REQUESTER_INACTIVE":
                return NextResponse.json(
                    {
                        success: false,
                        message: "로그인이 필요합니다.",
                    },
                    { status: 401 }
                );

            case "ADMIN_PERMISSION_REQUIRED":
                return NextResponse.json(
                    {
                        success: false,
                        message: "사용자별 예외 권한 설정 권한이 없습니다.",
                    },
                    { status: 403 }
                );

            case "USER_NOT_FOUND":
                return NextResponse.json(
                    {
                        success: false,
                        message: "존재하지 않는 사용자입니다.",
                    },
                    { status: 404 }
                );

            case "USER_INACTIVE":
                return NextResponse.json(
                    {
                        success: false,
                        message: "비활성 사용자는 권한을 설정할 수 없습니다.",
                    },
                    { status: 400 }
                );

            case "ADMIN_USER_PROTECTED":
                return NextResponse.json(
                    {
                        success: false,
                        message: "ADMIN 사용자는 예외 권한 설정 대상이 아닙니다.",
                    },
                    { status: 403 }
                );

            case "INVALID_USER_PERMISSION_REQUEST":
            case "INVALID_OVERRIDE_ENABLED":
            case "INVALID_PERMISSION_CHANGES":
                return NextResponse.json(
                    {
                        success: false,
                        message: "올바르지 않은 예외 권한 설정 정보입니다.",
                    },
                    { status: 400 }
                );

            case "DUPLICATE_PERMISSION_IDS":
                return NextResponse.json(
                    {
                        success: false,
                        message: "중복된 상세 권한 정보가 존재합니다.",
                    },
                    { status: 400 }
                );

            case "PERMISSION_NOT_CONFIGURABLE":
                return NextResponse.json(
                    {
                        success: false,
                        message: "설정할 수 없는 상세 권한이 포함되어 있습니다.",
                    },
                    { status: 403 }
                );
        }
    }

    /**
     * 기타 서버 오류 처리
     */
    logger.error("PERMISSIONS 처리 오류", error, { module: "PERMISSIONS" });

    return NextResponse.json(
        {
            success: false,
            message: fallbackMessage,
        },
        { status: 500 }
    );
}

/**
 * 사용자 ID 유효성 검사
 *
 * MySQL INT 범위 기준으로 검증합니다.
 */
function isValidUserId(userId: number): boolean {

    return (
        Number.isSafeInteger(userId) &&
        userId > 0 &&
        userId <= 2147483647
    );
}

/**
 * 사용자별 예외 권한 설정 조회
 *
 * GET /api/permissions/users/{id}
 *
 * - 로그인 인증 필요
 * - 사용자별 예외 권한 조회 권한 필요
 * - 시스템 관리 권한 필요
 * - 대상 사용자 활성 상태 확인
 * - ADMIN 사용자 제외
 * - 역할 기본 권한 및 사용자별 예외 권한 조회
 * - 접근 가능한 메뉴만 조회
 * - 시스템 메뉴 및 하위 메뉴 제외
 */
async function handleGET(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {

    try {

        /**
         * 1. 공통 인증 및 조회 권한 검사
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_OVERRIDE_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 2. 사용자 ID 조회
         */
        const { id } = await context.params;

        const userId = Number(id);

        /**
         * 3. 사용자 ID 유효성 검사
         */
        if (!isValidUserId(userId)) {

            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사용자 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 4. 사용자별 예외 권한 설정 정보 조회
         *
         * 서비스 내부에서 다음 항목을 검증합니다.
         *
         * - 요청자 시스템 관리 권한
         * - 대상 사용자 활성 상태
         * - 대상 사용자 ADMIN 여부
         * - 메뉴 접근 권한
         * - 시스템 메뉴 보호
         */
        const configuration =
            await getUserPermissionConfiguration(
                userId,
                auth.user.userId
            );

        /**
         * 5. 조회 결과 반환
         *
         * 사용자별 권한 정보의 캐싱을 방지합니다.
         */
        return NextResponse.json(
            {
                success: true,
                data: configuration,
            },
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        return handleConfigurationError(
            error,
            "사용자별 예외 권한 조회에 실패했습니다."
        );
    }
}

/**
 * 사용자별 예외 권한 설정 저장
 *
 * PUT /api/permissions/users/{id}
 *
 * - 로그인 인증 필요
 * - 사용자별 예외 권한 조회 및 수정 권한 필요
 * - 시스템 관리 권한 필요
 * - 대상 사용자 활성 상태 확인
 * - ADMIN 사용자 보호
 * - 메뉴 접근 권한 재검증
 * - 시스템 메뉴 및 하위 메뉴 설정 방지
 * - 저장 완료 후 실시간 권한 변경 이벤트 발행
 *
 * [ON]
 * 역할 기본 권한과 다른 기능만 예외로 저장합니다.
 *
 * [OFF]
 * 해당 사용자의 모든 예외 권한을 삭제합니다.
 */
async function handlePUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {

    try {

        /**
         * 1. 공통 인증 및 조회 권한 검사
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_OVERRIDE_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 2. 사용자별 예외 권한 수정 권한 검사
         *
         * 공통 인증 과정에서 조회한
         * 유효 권한 정보를 재사용합니다.
         */
        if (
            !auth.effectivePermissions.permissions.includes(
                "SYS_PERMISSION_OVERRIDE_UPDATE"
            )
        ) {

            return NextResponse.json(
                {
                    success: false,
                    message: "사용자별 예외 권한 수정 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

        /**
         * 3. 사용자 ID 조회
         */
        const { id } = await context.params;

        const userId = Number(id);

        /**
         * 4. 사용자 ID 유효성 검사
         */
        if (!isValidUserId(userId)) {

            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사용자 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 5. 요청 데이터 조회
         *
         * 잘못된 JSON 요청은 null로 처리합니다.
         */
        const body = await request.json()
            .catch(() => null);

        /**
         * 6. 요청 데이터 유효성 검사
         *
         * - 요청 객체 여부 확인
         * - ON/OFF 상태 Boolean 확인
         * - 변경 권한 배열 확인
         */
        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body) ||
            typeof body.overrideEnabled !== "boolean" ||
            !Array.isArray(body.changes)
        ) {

            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 요청 데이터입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 7. 사용자별 예외 권한 저장
         *
         * 서비스 내부에서 현재 DB 기준으로
         * 역할 기본 권한 및 메뉴 접근 권한을
         * 다시 조회하여 저장합니다.
         */
        const result =
            await saveUserPermissionConfiguration(
                userId,
                {
                    overrideEnabled:
                    body.overrideEnabled,

                    changes:
                    body.changes,
                },
                auth.user.userId
            );

        /**
         * 8. 실시간 권한 변경 이벤트 발행
         *
         * DB 트랜잭션이 정상적으로 완료된 이후
         * 실제 변경 사항이 존재하는 경우에만 발행합니다.
         *
         * 예외 권한 설정 및 해제로 인해
         * 영향받는 사용자에게 이벤트를 전달합니다.
         *
         * Redis 이벤트 발행 실패는
         * DB 저장 결과에 영향을 주지 않습니다.
         */
        if (
            result.changedCount > 0 &&
            result.affectedUserIds.length > 0
        ) {
            await publishPermissionChangedEvent({
                scope: "USERS",
                userIds: result.affectedUserIds,
            });
        }

        /**
         * 9. 저장 결과 메시지 구성
         */
        let message: string;

        if (result.changedCount === 0) {

            message =
                "변경된 예외 권한이 없습니다.";

        } else if (!result.overrideEnabled) {

            message =
                "예외 권한이 해제되었습니다. 역할 기본 권한이 적용됩니다.";

        } else {

            message =
                "사용자별 예외 권한이 저장되었습니다.";
        }

        /**
         * 10. 저장 결과 반환
         */
        return NextResponse.json({
            success: true,
            message,
            data: result,
        });

    } catch (error) {

        return handleConfigurationError(
            error,
            "사용자별 예외 권한 저장에 실패했습니다."
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/permissions/users/[id]",
    handleGET
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/permissions/users/[id]",
    handlePUT
);
