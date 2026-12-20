import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    SCHEDULE_PERMISSION_CODES,
} from "@/features/schedules/schedule-policy";

import {
    validateScheduleInput,
    validateScheduleQuery,
    isValidScheduleType,
    isValidScheduleId,
} from "@/features/schedules/validation";

import {
    ScheduleServiceError,
    getSchedules,
    createSchedule,
    getScheduleAttendeeOptions,
} from "@/features/schedules/service";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";


/**
 * 일정 API 오류 응답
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
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
    ) {
        return NextResponse.json(
            {
                success: false,
                code: "SCHEDULE_CONFLICT",
                message: "다른 작업이 진행 중입니다. 다시 시도해주세요.",
            },
            { status: 409 },
        );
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
 * 일정 목록 조회
 *
 * GET /api/schedules
 */
async function handleGET(request: Request) {

    try {
        const auth = await requirePermission(
            SCHEDULE_PERMISSION_CODES.ACCESS,
        );

        if (!auth.success) {
            return auth.response;
        }

        const { searchParams } = new URL(request.url);

        const attendeeType = searchParams.get("attendee_type");
        if (attendeeType !== null) {
            const rawDepartment = searchParams.get("department_id");
            const departmentId = rawDepartment === null ? null : Number(rawDepartment);
            const search = (searchParams.get("search") ?? "").trim();
            if (!isValidScheduleType(attendeeType) ||
                (departmentId !== null && !isValidScheduleId(departmentId)) ||
                search.length > 100) {
                throw new ScheduleServiceError("SCHEDULE_INVALID_ATTENDEE_QUERY", 400, "참석자 조회 조건이 올바르지 않습니다.");
            }
            const data = await getScheduleAttendeeOptions(auth.user, attendeeType, departmentId, search);
            return NextResponse.json({ success: true, data }, {
                headers: { "Cache-Control": "private, no-store" },
            });
        }

        const scheduleTypes =
            searchParams.get("schedule_types");

        const validation = validateScheduleQuery({
            start_dt: searchParams.get("start_dt"),
            end_dt: searchParams.get("end_dt"),

            schedule_types:
                scheduleTypes === null
                    ? undefined
                    : scheduleTypes === ""
                        ? []
                        : scheduleTypes.split(","),
        });

        if (!validation.success) {
            return NextResponse.json(
                {
                    success: false,
                    message: validation.message,
                },
                { status: 400 },
            );
        }

        const data = await getSchedules(
            auth.user,
            validation.data,
        );

        return NextResponse.json(
            {
                success: true,
                data,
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
            "일정 목록 조회에 실패했습니다.",
        );
    }
}


/**
 * 일정 등록
 *
 * POST /api/schedules
 */
async function handlePOST(request: Request) {

    try {
        const auth = await requirePermission(
            SCHEDULE_PERMISSION_CODES.ACCESS,
        );

        if (!auth.success) {
            return auth.response;
        }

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

        const schedule = await createSchedule(
            auth.user,
            validation.data,
        );

        return NextResponse.json(
            {
                success: true,
                data: schedule,
                message: "일정이 등록되었습니다.",
            },
            {
                status: 201,
                headers: {
                    "Cache-Control": "private, no-store",
                },
            },
        );

    } catch (error) {

        return handleScheduleError(
            error,
            "일정 등록에 실패했습니다.",
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/schedules",
    handleGET
);

export const POST = withRequestLogging(
    "POST",
    "/api/schedules",
    handlePOST
);
