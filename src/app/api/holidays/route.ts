import { NextResponse } from "next/server";

import {
    getAuthenticatedUser,
} from "@/lib/auth/api-auth";

import {
    getHolidays,
    HolidayQueryError,
} from "@/features/holidays/service";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";


/**
 * 기간별 공휴일 조회
 *
 * GET /api/holidays
 */
async function handleGET(request: Request) {

    try {

        const user = await getAuthenticatedUser();

        if (!user) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                },
            );
        }

        const { searchParams } = new URL(request.url);

        const startDate = searchParams.get("start");
        const endDate = searchParams.get("end");

        if (!startDate || !endDate) {
            return NextResponse.json(
                {
                    success: false,
                    message: "시작일과 종료일을 입력해주세요.",
                },
                {
                    status: 400,
                },
            );
        }

        const data = await getHolidays(
            startDate,
            endDate,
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

        if (error instanceof HolidayQueryError) {
            return NextResponse.json(
                {
                    success: false,
                    message: error.message,
                },
                {
                    status: 400,
                },
            );
        }

        logger.error("공휴일 조회 실패", error, { module: "HOLIDAYS" });

        return NextResponse.json(
            {
                success: false,
                message: "공휴일 조회에 실패했습니다.",
            },
            {
                status: 500,
            },
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/holidays",
    handleGET
);
