import { NextRequest, NextResponse } from "next/server";
import { createIdentityVerification } from "@/features/identity-verification/service";
import { verifyInitialLoginToken } from "@/lib/auth/jwt";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 본인인증 요청 API
 *
 * POST /api/auth/identity/request
 *
 * - 최초 로그인 전용 JWT 조회 및 검증
 * - 최초 로그인 사원의 회원가입 가능 여부 확인
 * - 최초 로그인 사원과 본인인증 세션 연결
 * - 본인인증 세션 토큰을 HttpOnly 쿠키에 저장
 * - 본인인증 요청 ID 및 만료 일시 반환
 */
async function handlePOST(request: NextRequest) {
    try {
        /**
         * 최초 로그인 전용 JWT 조회
         */
        const initialLoginToken =
            request.cookies.get("initial_login_token")?.value;

        // 최초 로그인 세션 존재 여부 확인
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

        // 최초 로그인 인증 정보 유효성 확인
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
         * 본인인증 요청 및 세션 생성
         *
         * - 최초 로그인 JWT에서 검증된 사원 ID 사용
         * - 사원의 재직 상태 및 회원가입 여부 검증
         * - 최초 로그인 사원과 본인인증 세션 연결
         */
        const {
            identityVerificationId,
            sessionToken,
            expireDt,
        } = await createIdentityVerification(
            initialLoginPayload.employeeId
        );

        /**
         * 본인인증 요청 성공 응답
         */
        const response = NextResponse.json(
            {
                success: true,
                data: {
                    identityVerificationId,
                    expireDt,
                },
            },
            { status: 201 }
        );

        /**
         * 본인인증 세션 토큰을 HttpOnly 쿠키에 저장
         */
        response.cookies.set("identity_session", sessionToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            expires: expireDt,
        });

        // 본인인증 응답 캐싱 방지
        response.headers.set("Cache-Control", "no-store");

        return response;
    } catch (error) {
        logger.error("본인인증 요청 생성 오류", error, { module: "AUTH" });

        return NextResponse.json(
            {
                success: false,
                message: "본인인증 요청을 생성하지 못했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const POST = withRequestLogging(
    "POST",
    "/api/auth/identity/request",
    handlePOST
);
