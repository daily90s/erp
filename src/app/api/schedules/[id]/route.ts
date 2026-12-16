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
    validateScheduleInput,
} from "@/features/schedules/validation";

import {
    ScheduleServiceError,
    getScheduleDetail,
    updateSchedule,
    deleteSchedule,
} from "@/features/schedules/service";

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

    console.error(fallbackMessage, error);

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
export async function GET(
    _request: Request,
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
export async function PUT(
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
export async function DELETE(
    _request: Request,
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