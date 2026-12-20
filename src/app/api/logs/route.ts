import {
    NextRequest,
    NextResponse,
} from "next/server";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    logger,
} from "@/lib/logging/logger";

import {
    withRequestLogging,
} from "@/lib/logging/request-logger";

import {
    LOG_PERMISSION_CODES,
} from "@/features/logging/policy";

import {
    getSystemLogs,
} from "@/features/logging/service";

import {
    LogViewerError,
    validateLogQuery,
} from "@/features/logging/validation";

/** 서버 파일 조회 및 동적 인증 처리 */
export const runtime = "nodejs";

/** 관리자별 민감한 로그 응답은 캐싱하지 않습니다. */
export const dynamic = "force-dynamic";

const RESPONSE_HEADERS = {
    "Cache-Control": "private, no-store",
};

/**
 * 시스템 로그 조회 API
 *
 * GET /api/logs
 *
 * 1. 사용자 공통 인증 및 상세 권한 확인
 * 2. 시스템 관리 영역 접근 권한 확인
 * 3. 날짜 및 검색 조건 검증
 * 4. 제한된 범위의 서버 로그 조회
 * 5. 허용된 로그 필드 및 페이지 정보 반환
 *
 * 로그 파일을 직접 다운로드하거나 변경하는 기능은 제공하지 않습니다.
 */
async function handleGET(
    request: NextRequest
) {
    try {
        // 권한을 확인하기 전에는 서버 로그 파일에 접근하지 않습니다.
        const auth = await requirePermission(
            LOG_PERMISSION_CODES.READ
        );

        if (!auth.success) {
            auth.response.headers.set(
                "Cache-Control",
                RESPONSE_HEADERS["Cache-Control"]
            );

            return auth.response;
        }

        // 일반 업무 역할을 통한 시스템 로그 접근을 추가로 차단합니다.
        if (!auth.effectivePermissions.canAccessSystemManagement) {
            return NextResponse.json(
                {
                    success: false,
                    message: "시스템 관리 권한이 필요합니다.",
                },
                {
                    status: 403,
                    headers: RESPONSE_HEADERS,
                }
            );
        }

        const query = validateLogQuery(
            request.nextUrl.searchParams
        );

        const data = await getSystemLogs(query);

        return NextResponse.json(
            {
                success: true,
                data,
            },
            {
                headers: RESPONSE_HEADERS,
            }
        );
    } catch (error) {
        // 입력 및 동시 실행 제한은 일반 서버 장애와 구분합니다.
        if (error instanceof LogViewerError) {
            return NextResponse.json(
                {
                    success: false,
                    message: error.message,
                },
                {
                    status: error.status,
                    headers: RESPONSE_HEADERS,
                }
            );
        }

        // 실제 파일 경로 및 원본 오류 메시지는 응답하지 않습니다.
        logger.error(
            "시스템 로그 조회 실패",
            error,
            {
                module: "LOGGING",
                operation: "getSystemLogs",
            }
        );

        return NextResponse.json(
            {
                success: false,
                message: "시스템 로그를 조회하지 못했습니다.",
            },
            {
                status: 500,
                headers: RESPONSE_HEADERS,
            }
        );
    }
}

/** 요청 ID 및 접근 로그를 기존 공통 처리 방식으로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/logs",
    handleGET
);
