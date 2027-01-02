import { NextResponse } from "next/server";
import { logger } from "@/lib/logging/logger";
import { withRequestLogging } from "@/lib/logging/request-logger";
import {
    getUsers,
    getUserManagementRows,
} from "@/features/users/service";
import { requirePermission } from "@/lib/permissions/api-permission";

/**
 * 사용자 목록 조회 API
 *
 * GET /api/users
 *
 * - 기본 조회: 기존 계정 목록 응답 유지
 * - view=employees: 미가입 사원을 포함한 사용자 관리 목록 반환
 * - 연결된 사원 정보 포함
 * - 사용자별 권한 정보 포함
 * - 비밀번호 해시는 반환하지 않음
 * - 로그인 인증 및 사용자 조회 권한 필요
 */
async function handleGET(request: Request) {
    try {
        /**
         * 공통 인증 및 사용자 조회 권한 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. SYS_USER_READ 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("SYS_USER_READ");

        if (!auth.success) {
            return auth.response;
        }

        // 기존 계정 목록 소비자와 사용자 관리 화면의 응답 구조를 구분합니다.
        const view = new URL(request.url).searchParams.get("view");
        const users = view === "employees"
            ? await getUserManagementRows()
            : await getUsers();

        return NextResponse.json(
            {
                success: true,
                data: users,
            },
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );
    } catch (error) {
        logger.error(
            "사용자 목록 조회 실패:",
            error,
            { module: "USERS" }
        );

        return NextResponse.json(
            {
                success: false,
                message: "사용자 목록 조회 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/users",
    handleGET
);
