import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/api-auth";
import { getNotifications, readNotifications } from "@/features/notifications/service";
import { NotificationError, validateNotificationQuery, validateNotificationReadInput } from "@/features/notifications/validation";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

const HEADERS = { "Cache-Control": "private, no-store" };

/** 모든 알림 응답은 사용자별 데이터이므로 HTTP 캐시를 금지한다. */
function respond(data: unknown, status = 200) {
    return NextResponse.json(data, { status, headers: HEADERS });
}

/** 서버 내부 오류 정보는 응답에 노출하지 않는다. */
function handleError(error: unknown, fallback: string) {
    if (error instanceof NotificationError) {
        return respond({ success: false, message: error.message }, error.status);
    }
    logger.error("NOTIFICATIONS 처리 오류", error, { module: "NOTIFICATIONS" });
    return respond({ success: false, message: fallback }, 500);
}

/**
 * GET /api/notifications?cursor=123&limit=20
 * 공통 로그인 인증만 필요하며 별도 ADMIN 또는 메뉴 권한을 요구하지 않는다.
 */
async function handleGET(request: Request) {
    try {
        const user = await getAuthenticatedUser();
        if (!user) {
            return respond({ success: false, message: "로그인이 필요합니다." }, 401);
        }
        const { cursor, limit } = validateNotificationQuery(new URL(request.url).searchParams);
        return respond({ success: true, data: await getNotifications(user.userId, cursor, limit) });
    } catch (error) {
        return handleError(error, "알림 목록을 조회하지 못했습니다.");
    }
}

/**
 * PATCH /api/notifications
 * { action: "ONE", notificationId: 1 } 또는 { action: "ALL" }
 * 서버에서 확인한 로그인 사용자 정보만 사용한다.
 */
async function handlePATCH(request: Request) {
    try {
        const user = await getAuthenticatedUser();
        if (!user) {
            return respond({ success: false, message: "로그인이 필요합니다." }, 401);
        }

        // 일반 HTML 폼의 교차 출처 요청을 허용하지 않는다.
        if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
            request.headers.get("sec-fetch-site") === "cross-site") {
            return respond({ success: false, message: "유효하지 않은 알림 요청입니다." }, 415);
        }

        const body: unknown = await request.json().catch(() => null);
        const input = validateNotificationReadInput(body);
        return respond({ success: true, data: await readNotifications(user, input) });
    } catch (error) {
        return handleError(error, "알림을 읽음 처리하지 못했습니다.");
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/notifications",
    handleGET
);

export const PATCH = withRequestLogging(
    "PATCH",
    "/api/notifications",
    handlePATCH
);
