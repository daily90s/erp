import { NextResponse } from "next/server";

import {
    getPermissionConfigurationRoles,
} from "@/features/permissions/configuration/role-service";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 역할별 상세 권한 설정 대상 목록 조회
 *
 * GET /api/permissions/roles
 *
 * - 로그인 인증 필요
 * - 상세 권한 설정 조회 권한 필요
 * - 시스템 관리 권한 필요
 * - 활성 역할만 조회
 * - ADMIN 역할은 설정 대상에서 제외
 */
async function handleGET() {

    try {

        /**
         * 1. 공통 인증 및 상세 권한 설정 조회 권한 검사
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_DETAIL_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 2. 상세 권한 설정 대상 역할 목록 조회
         *
         * 서비스 내부에서 요청자의
         * 활성 상태 및 시스템 관리 권한을 재검증합니다.
         */
        const roles =
            await getPermissionConfigurationRoles(
                auth.user.userId
            );

        /**
         * 3. 조회 결과 반환
         */
        return NextResponse.json({
            success: true,
            data: roles,
        });

    } catch (error) {

        /**
         * 서비스 검증 오류 처리
         */
        if (error instanceof Error) {

            switch (error.message) {

                /**
                 * 비활성 사용자 또는 인증 불가
                 */
                case "REQUESTER_INACTIVE":

                    return NextResponse.json(
                        {
                            success: false,
                            message: "로그인이 필요합니다.",
                        },
                        {
                            status: 401,
                        }
                    );

                /**
                 * 시스템 관리 권한 부족
                 */
                case "ADMIN_PERMISSION_REQUIRED":

                    return NextResponse.json(
                        {
                            success: false,
                            message: "상세 권한 설정에 접근할 권한이 없습니다.",
                        },
                        {
                            status: 403,
                        }
                    );
            }
        }

        /**
         * 기타 서버 오류 처리
         */
        logger.error("상세 권한 설정 대상 역할 목록 조회 실패", error, { module: "PERMISSIONS" });

        return NextResponse.json(
            {
                success: false,
                message: "역할 목록 조회에 실패했습니다.",
            },
            {
                status: 500,
            }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/permissions/roles",
    handleGET
);
