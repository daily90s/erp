import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";

import {
    MenuServiceError,
} from "@/features/menus/service";

import { logger } from "@/lib/logging/logger";

/**
 * 메뉴 관리 API 공통 오류 응답
 */
export function handleMenuApiError(
    error: unknown,
    defaultMessage: string
): NextResponse {

    /**
     * 메뉴 Service에서 발생한 업무 오류
     */
    if (error instanceof MenuServiceError) {
        return NextResponse.json(
            {
                success: false,
                code: error.code,
                message: error.message,
            },
            {
                status: error.status,
            }
        );
    }

    /**
     * 잘못된 JSON 요청
     */
    if (error instanceof SyntaxError) {
        return NextResponse.json(
            {
                success: false,
                code: "INVALID_JSON",
                message: "요청 데이터 형식이 올바르지 않습니다.",
            },
            { status: 400 }
        );
    }

    /**
     * Prisma DB 오류 처리
     */
    if (
        error instanceof
        Prisma.PrismaClientKnownRequestError
    ) {

        // UNIQUE 제약조건 위반
        if (error.code === "P2002") {
            return NextResponse.json(
                {
                    success: false,
                    code: "DUPLICATE_MENU",
                    message: "이미 등록된 메뉴 코드, 메뉴명 또는 메뉴 경로입니다.",
                },
                { status: 409 }
            );
        }

        // FK 제약조건 위반
        if (error.code === "P2003") {
            return NextResponse.json(
                {
                    success: false,
                    code: "INVALID_MENU_RELATION",
                    message: "메뉴 참조 관계가 올바르지 않습니다.",
                },
                { status: 409 }
            );
        }

        // 수정 대상 없음
        if (error.code === "P2025") {
            return NextResponse.json(
                {
                    success: false,
                    code: "MENU_NOT_FOUND",
                    message: "존재하지 않는 메뉴입니다.",
                },
                { status: 404 }
            );
        }

        // 트랜잭션 충돌
        if (error.code === "P2034") {
            return NextResponse.json(
                {
                    success: false,
                    code: "MENU_TRANSACTION_CONFLICT",
                    message: "다른 변경 작업이 진행 중입니다. 다시 시도해 주세요.",
                },
                { status: 409 }
            );
        }
    }

    /**
     * 예상하지 못한 서버 오류
     *
     * 내부 오류 정보는 서버 콘솔에만 기록합니다.
     */
    logger.error("MENUS 처리 오류", error, { module: "MENUS" });

    return NextResponse.json(
        {
            success: false,
            code: "INTERNAL_SERVER_ERROR",
            message: defaultMessage,
        },
        { status: 500 }
    );
}