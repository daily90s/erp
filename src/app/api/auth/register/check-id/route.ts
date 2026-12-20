import { NextRequest, NextResponse } from "next/server";
import { verifyInitialLoginToken } from "@/lib/auth/jwt";
import { checkLoginIdAvailability } from "@/features/users/service";
import {
    getVerifiedIdentitySession,
} from "@/features/identity-verification/service";
import {
    normalizeLoginId,
    validateLoginId,
    LOGIN_ID_VALIDATION_MESSAGE,
} from "@/lib/validation";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 회원가입 로그인 ID 중복 확인 API
 *
 * POST /api/auth/register/check-id
 *
 * - 최초 로그인 전용 JWT 검증
 * - 본인인증 완료 세션 검증
 * - 최초 로그인 사원 정보 일치 여부 확인
 * - 로그인 ID 정규화 및 유효성 검사
 * - 기존 사용자 로그인 ID 중복 확인
 * - 다른 사원의 사번과 중복 여부 확인
 */
async function handlePOST(request: NextRequest) {
    try {
        /**
         * 최초 로그인 전용 JWT 조회
         */
        const initialLoginToken =
            request.cookies.get("initial_login_token")?.value;

        if (!initialLoginToken) {
            return NextResponse.json(
                {
                    success: false,
                    message: "최초 로그인이 필요합니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 최초 로그인 전용 JWT 검증
         */
        const initialLoginPayload =
            await verifyInitialLoginToken(initialLoginToken);

        if (!initialLoginPayload) {
            return NextResponse.json(
                {
                    success: false,
                    message: "최초 로그인 인증 정보가 유효하지 않습니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 본인인증 세션 토큰 조회
         */
        const sessionToken =
            request.cookies.get("identity_session")?.value;

        if (!sessionToken) {
            return NextResponse.json(
                {
                    success: false,
                    message: "본인인증이 필요합니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 본인인증 완료 세션 검증
         */
        const verifiedSession =
            await getVerifiedIdentitySession(
                sessionToken,
                initialLoginPayload.employeeId
            );

        if (!verifiedSession) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효한 본인인증 세션이 존재하지 않습니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 최초 로그인 사번 일치 여부 확인
         */
        if (
            verifiedSession.employeeNumber !==
            initialLoginPayload.employeeNumber
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "최초 로그인 사원 정보가 일치하지 않습니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 요청 데이터 조회
         */
        const body = await request.json().catch(() => null);

        const loginId = body?.loginId;

        /**
         * 로그인 ID 데이터 타입 검사
         */
        if (typeof loginId !== "string") {
            return NextResponse.json(
                {
                    success: false,
                    message: LOGIN_ID_VALIDATION_MESSAGE,
                },
                { status: 400 }
            );
        }

        /**
         * 로그인 ID 정규화
         *
         * - 영문 대문자를 소문자로 변환
         */
        const normalizedLoginId = normalizeLoginId(loginId);

        /**
         * 로그인 ID 유효성 검사
         *
         * - 4~20자
         * - 영문 소문자 및 숫자만 허용
         */
        if (!validateLoginId(normalizedLoginId)) {
            return NextResponse.json(
                {
                    success: false,
                    message: LOGIN_ID_VALIDATION_MESSAGE,
                },
                { status: 400 }
            );
        }

        /**
         * 로그인 ID 중복 확인
         */
        const result = await checkLoginIdAvailability(
            initialLoginPayload.employeeId,
            normalizedLoginId
        );

        /**
         * 중복 확인 결과 반환
         */
        return NextResponse.json(
            {
                success: true,
                message: result.message,
                data: {
                    available: result.available,
                },
            },
            {
                status: 200,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {
        logger.error("로그인 ID 중복 확인 API 오류", error, { module: "AUTH" });

        return NextResponse.json(
            {
                success: false,
                message: "아이디 중복 확인 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const POST = withRequestLogging(
    "POST",
    "/api/auth/register/check-id",
    handlePOST
);
