import { NextRequest, NextResponse } from "next/server";
import { authenticateAccessToken } from "@/lib/auth/api-auth";
import { authCacheReader } from "@/features/auth/cache-read";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 현재 로그인 사용자 조회
 *
 * GET /api/auth/current-user
 *
 * - 공통 사용자 인증 검사
 * - JWT와 DB의 인증 버전 일치 여부 확인
 * - 사용자 기본 정보 및 권한 목록 반환
 * - 불필요한 로그인 ID 및 인증 정보 반환 제외
 */
async function handleGET(request: NextRequest) {
    try {
        // HttpOnly 쿠키에서 JWT 조회
        const token = request.cookies.get("access_token")?.value;

        if (!token) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 공통 사용자 인증 검사
         *
         * - JWT 서명 및 만료 시간 검증
         * - DB 사용자 존재 여부 확인
         * - 사용자 활성 상태 확인
         * - JWT와 DB의 인증 버전 일치 여부 확인
         */
        const user = await authenticateAccessToken(token);

        // 사용자 인증 실패 시 인증 오류 반환
        if (!user) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않거나 만료된 인증 정보입니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 인증을 완료한 사용자의 기본 정보 및 유효 권한 조회
         *
         * 동일한 DB 캐시 버전을 기준으로 조회하며, Redis 장애 또는
         * 버전 확인 실패 시 기존 DB 조회 방식으로 대체합니다.
         * JWT 및 계정 상태 검증은 위의 공통 인증에서 직접 수행합니다.
         */
        const { profile, effectivePermissions } =
            await authCacheReader.getCurrentUserData(user);

        // 사용자와 연결된 사원 정보가 없는 경우
        if (!profile) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사용할 수 없는 계정입니다.",
                },
                { status: 401 }
            );
        }

        return NextResponse.json({
            success: true,
            data: {
                // 사용자 기본 정보
                userId: user.userId,

                // 사용자와 연결된 사원 정보
                employeeId: user.employeeId,
                employeeName: profile.employeeName,
                employeeNumber: profile.employeeNumber,
                departmentName: profile.departmentName,

                // 직접 부여 및 상속을 통해 획득한 유효 권한 코드 목록
                roles: effectivePermissions.roles,
                canAccessSystemManagement: effectivePermissions.canAccessSystemManagement,

                // 접근 가능한 메뉴 코드 목록
                menus: effectivePermissions.menus,

                // 실행 가능한 상세 기능 권한 코드 목록
                permissions: effectivePermissions.permissions,

                // 사이드바 구성용 메뉴 계층 정보
                // 접근 가능한 메뉴 및 상위 메뉴의 계층 구조 반환
                sidebarMenus: effectivePermissions.sidebarMenus,
            },
        });
    } catch (error) {
        logger.error("로그인 사용자 조회 오류", error, { module: "AUTH" });

        return NextResponse.json(
            {
                success: false,
                message: "사용자 정보를 조회하지 못했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/auth/current-user",
    handleGET
);
