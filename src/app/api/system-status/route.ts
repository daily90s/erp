import { NextResponse } from "next/server";

import { requirePermission } from "@/lib/permissions/api-permission";
import { getSystemStatus } from "@/features/system-status/service";

import { withRequestLogging } from "@/lib/logging/request-logger";

/**
 * 시스템 상태는 실시간 조회 정보이므로 공유 캐시 및 브라우저 캐시를 사용하지 않는다.
 */
const RESPONSE_HEADERS = {
    "Cache-Control": "private, no-store",
};

/**
 * 관리자 전용 시스템 상태 조회
 *
 * GET /api/system-status
 */
async function handleGET() {
    try {
        // 1. 로그인 및 시스템 상태 조회 상세 권한 확인
        const auth = await requirePermission(
            "DASHBOARD_SYSTEM_STATUS_READ"
        );

        // 2. 인증 실패(401) 또는 권한 부족(403) 시 점검을 실행하지 않는다.
        if (!auth.success) {
            return auth.response;
        }

        // 3. 인증된 관리자 요청에 대해서만 서버 연결 상태를 확인한다.
        const data = await getSystemStatus();

        // 4. 개별 서비스 점검 실패도 상태값으로 반환하여 조회 자체의 실패와 구분한다.
        return NextResponse.json(
            { success: true, data },
            { headers: RESPONSE_HEADERS },
        );
    } catch {
        // 인증 자체를 확인하지 못한 경우에도 관리자 정보는 공개하지 않는다.
        // 인증 DB 오류 등 전체 조회 실패는 503으로 응답하며 내부 오류 정보는 제외한다.
        return NextResponse.json(
            {
                success: false,
                message: "시스템 상태를 확인할 수 없습니다.",
            },
            {
                status: 503,
                headers: RESPONSE_HEADERS,
            },
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/system-status",
    handleGET
);
