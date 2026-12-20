import { NextResponse } from "next/server";
import {
    getRoles,
    createRole,
} from "@/features/roles/service";
import { requirePermission } from "@/lib/permissions/api-permission";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 권한 목록 조회
 * GET /api/roles
 *
 * - 로그인 인증 필요
 * - 권한 목록 조회 권한 필요
 */
async function handleGET() {
    try {
        /**
         * 공통 인증 및 권한 목록 조회 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. SYS_PERMISSION_BUSINESS_READ 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_BUSINESS_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 권한 목록 조회
         */
        const roles = await getRoles();

        return NextResponse.json({
            success: true,
            data: roles,
        });
    } catch (error) {
        logger.error("권한 목록 조회 실패", error, { module: "ROLES" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 목록 조회에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 권한 등록
 * POST /api/roles
 *
 * - 로그인 인증 필요
 * - 권한 조회 및 등록 권한 필요
 * - 권한 등록 입력값 검증
 * - 시스템 권한 코드 사용 금지
 * - 기본 USER 권한 자동 상속
 */
async function handlePOST(request: Request) {
    try {
        /**
         * 공통 인증 및 권한 등록 검사
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_BUSINESS_CREATE"
        );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 권한 조회 권한 추가 검사
         */
        if (
            !auth.effectivePermissions.permissions.includes(
                "SYS_PERMISSION_BUSINESS_READ"
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 조회 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

        /**
         * 요청 데이터 조회
         */
        const body = await request.json().catch(() => null);

        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 요청 데이터입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 필수 입력값 정규화
         */
        const roleCode =
            typeof body.role_code === "string"
                ? body.role_code.trim()
                : "";

        const roleName =
            typeof body.role_name === "string"
                ? body.role_name.trim()
                : "";

        /**
         * 필수 입력값 검증
         */
        if (!roleCode || !roleName) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 코드와 권한명을 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 코드 및 권한명 길이 검증
         */
        if (roleCode.length > 50 || roleName.length > 100) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 코드는 50자, 권한명은 100자 이내로 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 설명 타입 검증
         */
        if (
            body.role_description !== undefined &&
            body.role_description !== null &&
            typeof body.role_description !== "string"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 권한 설명입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 설명 정규화
         */
        const roleDescription =
            typeof body.role_description === "string"
                ? body.role_description.trim() || null
                : null;

        /**
         * 권한 설명 길이 검증
         */
        if (roleDescription && roleDescription.length > 500) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 설명은 500자 이내로 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 사용 상태 기본값 설정
         */
        const useYn =
            body.use_yn === undefined
                ? "Y"
                : body.use_yn;

        /**
         * 사용 상태 검증
         */
        if (useYn !== "Y" && useYn !== "N") {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사용 상태입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 비활성 상태로 등록하는 경우
         * 상태 변경 권한 추가 검사
         */
        if (
            useYn === "N" &&
            !auth.effectivePermissions.permissions.includes(
                "SYS_PERMISSION_BUSINESS_UPDATE_STATUS"
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 상태 변경 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

        /**
         * 신규 권한 등록
         *
         * 현재 로그인 사용자 ID를 전달하여
         * 트랜잭션 내부에서 요청자 권한 재검증
         */
        const role = await createRole(
            auth.user.userId,
            roleCode,
            roleName,
            roleDescription,
            useYn
        );

        return NextResponse.json(
            {
                success: true,
                data: role,
            },
            { status: 201 }
        );
    } catch (error) {

        /**
         * 권한 코드 중복 검사
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2002"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "이미 사용 중인 권한 코드입니다.",
                },
                { status: 409 }
            );
        }

        /**
         * 권한 등록 서비스 검증 오류 처리
         */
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

                case "ROLE_READ_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "권한 조회 권한이 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ROLE_ACTION_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "권한 등록 권한이 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ROLE_STATUS_UPDATE_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "권한 상태 변경 권한이 없습니다.",
                        },
                        { status: 403 }
                    );

                case "SYSTEM_ROLE_CODE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한 코드는 사용할 수 없습니다.",
                        },
                        { status: 400 }
                    );

                case "DEFAULT_ROLE_NOT_AVAILABLE":
                    logger.error("기본 USER 권한 설정 오류", error, { module: "ROLES" });

                    return NextResponse.json(
                        {
                            success: false,
                            message: "기본 권한 설정에 문제가 있습니다.",
                        },
                        { status: 500 }
                    );
            }
        }

        /**
         * 기타 권한 등록 오류 처리
         */
        logger.error("권한 등록 실패", error, { module: "ROLES" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 등록에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/roles",
    handleGET
);

export const POST = withRequestLogging(
    "POST",
    "/api/roles",
    handlePOST
);
