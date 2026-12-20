import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    SCHEDULE_PERMISSION_CODES,
} from "@/features/schedules/schedule-policy";

import {
    isValidScheduleId,
    isValidScheduleDateTime,
    validateScheduleInput,
} from "@/features/schedules/validation";

import {
    ScheduleServiceError,
    getScheduleDetail,
    updateSchedule,
    deleteSchedule,
    respondToSchedule,
} from "@/features/schedules/service";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 일정 단건 API 파라미터
 */
interface RouteContext {
    params: Promise<{
        id: string;
    }>;
}

/**
 * 일정 ID 검증
 */
async function getScheduleId(
    context: RouteContext,
): Promise<number> {

    const { id } = await context.params;

    const scheduleId = Number(id);

    if (
        !/^[1-9]\d*$/.test(id) ||
        !isValidScheduleId(scheduleId)
    ) {
        throw new ScheduleServiceError(
            "SCHEDULE_INVALID_ID",
            400,
            "올바르지 않은 일정 ID입니다.",
        );
    }

    return scheduleId;
}


/**
 * 특정 반복 회차 식별 일시 검증
 */
function getOriginalStartDt(request: Request): string | undefined {
    const value = new URL(request.url).searchParams.get("original_start_dt");
    if (value === null) return undefined;
    if (!isValidScheduleDateTime(value)) {
        throw new ScheduleServiceError("SCHEDULE_INVALID_OCCURRENCE", 400, "올바르지 않은 반복 회차 정보입니다.");
    }
    return new Date(value).toISOString();
}

/**
 * 일정 단건 API 오류 응답
 */
function handleScheduleError(
    error: unknown,
    fallbackMessage: string,
) {

    if (error instanceof ScheduleServiceError) {
        return NextResponse.json(
            {
                success: false,
                code: error.code,
                message: error.message,
            },
            { status: error.status },
        );
    }

    if (
        error instanceof Prisma.PrismaClientKnownRequestError
    ) {
        switch (error.code) {

            case "P2025":
                return NextResponse.json(
                    {
                        success: false,
                        code: "SCHEDULE_NOT_FOUND",
                        message: "조회할 수 없는 일정입니다.",
                    },
                    { status: 404 },
                );

            case "P2034":
                return NextResponse.json(
                    {
                        success: false,
                        code: "SCHEDULE_CONFLICT",
                        message: "다른 작업이 진행 중입니다. 다시 시도해주세요.",
                    },
                    { status: 409 },
                );
        }
    }

    logger.error("SCHEDULES 처리 오류", error, { module: "SCHEDULES" });

    return NextResponse.json(
        {
            success: false,
            message: fallbackMessage,
        },
        { status: 500 },
    );
}


/**
 * 일정 상세 조회
 *
 * GET /api/schedules/{id}
 */
async function handleGET(
    request: Request,
    context: RouteContext,
) {

    try {
        const auth = await requirePermission(
            SCHEDULE_PERMISSION_CODES.ACCESS,
        );

        if (!auth.success) {
            return auth.response;
        }

        const scheduleId = await getScheduleId(context);

        const schedule = await getScheduleDetail(
            auth.user,
            scheduleId,
            getOriginalStartDt(request),
        );

        return NextResponse.json(
            {
                success: true,
                data: schedule,
            },
            {
                headers: {
                    "Cache-Control": "private, no-store",
                },
            },
        );

    } catch (error) {

        return handleScheduleError(
            error,
            "일정 상세 조회에 실패했습니다.",
        );
    }
}


/**
 * 일정 수정
 *
 * PUT /api/schedules/{id}
 */
async function handlePUT(
    request: Request,
    context: RouteContext,
) {

    try {
        const auth = await requirePermission(
            SCHEDULE_PERMISSION_CODES.ACCESS,
        );

        if (!auth.success) {
            return auth.response;
        }

        const scheduleId = await getScheduleId(context);

        const body: unknown =
            await request.json().catch(() => null);

        const validation = validateScheduleInput(body);

        if (!validation.success) {
            return NextResponse.json(
                {
                    success: false,
                    message: validation.message,
                },
                { status: 400 },
            );
        }

        const schedule = await updateSchedule(
            auth.user,
            scheduleId,
            validation.data,
            getOriginalStartDt(request),
        );

        return NextResponse.json(
            {
                success: true,
                data: schedule,
                message: "일정이 수정되었습니다.",
            },
            {
                headers: {
                    "Cache-Control": "private, no-store",
                },
            },
        );

    } catch (error) {

        return handleScheduleError(
            error,
            "일정 수정에 실패했습니다.",
        );
    }
}


/**
 * 일정 삭제
 *
 * DELETE /api/schedules/{id}
 */
async function handleDELETE(
    request: Request,
    context: RouteContext,
) {

    try {
        const auth = await requirePermission(
            SCHEDULE_PERMISSION_CODES.ACCESS,
        );

        if (!auth.success) {
            return auth.response;
        }

        const scheduleId = await getScheduleId(context);

        await deleteSchedule(
            auth.user,
            scheduleId,
            getOriginalStartDt(request),
        );

        return NextResponse.json(
            {
                success: true,
                data: null,
                message: "일정이 삭제되었습니다.",
            },
            {
                headers: {
                    "Cache-Control": "private, no-store",
                },
            },
        );

    } catch (error) {

        return handleScheduleError(
            error,
            "일정 삭제에 실패했습니다.",
        );
    }
}

/**
 * 참석 여부 응답
 * PATCH /api/schedules/{id}?original_start_dt=...
 */
async function handlePATCH(request: Request, context: RouteContext) {
    try {
        const auth = await requirePermission(SCHEDULE_PERMISSION_CODES.ACCESS);
        if (!auth.success) return auth.response;
        const scheduleId = await getScheduleId(context);
        const body: unknown = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || !("response_status" in body) ||
            (body.response_status !== "ACCEPTED" && body.response_status !== "DECLINED")) {
            throw new ScheduleServiceError("SCHEDULE_INVALID_RESPONSE", 400, "올바른 참석 응답을 선택해 주세요.");
        }
        await respondToSchedule(auth.user, scheduleId, body.response_status, getOriginalStartDt(request));
        return NextResponse.json({ success: true, data: null }, {
            headers: { "Cache-Control": "private, no-store" },
        });
    } catch (error) {
        return handleScheduleError(error, "참석 응답 저장에 실패했습니다.");
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/schedules/[id]",
    handleGET
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/schedules/[id]",
    handlePUT
);

export const DELETE = withRequestLogging(
    "DELETE",
    "/api/schedules/[id]",
    handleDELETE
);

export const PATCH = withRequestLogging(
    "PATCH",
    "/api/schedules/[id]",
    handlePATCH
);
