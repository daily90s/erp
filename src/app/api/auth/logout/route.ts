import { NextResponse } from "next/server";

import { withRequestLogging } from "@/lib/logging/request-logger";

/**
 * 로그아웃 API
 *
 * POST /api/auth/logout
 *
 * - 정식 로그인 인증 쿠키 제거
 * - 최초 로그인 인증 쿠키 제거
 * - 강제 비밀번호 변경 인증 쿠키 제거
 * - 회원가입 본인인증 세션 쿠키 제거
 */
async function handlePOST() {

    const response = NextResponse.json({
        success: true,
        message: "로그아웃되었습니다.",
    });

    /**
     * 브라우저에 저장된 인증 쿠키 제거
     *
     * 인증 목적과 관계없이 로그아웃 시
     * 기존 인증 쿠키를 모두 제거합니다.
     */
    const cookieNames = [
        "access_token",
        "initial_login_token",
        "password_change_token",
        "identity_session",
    ];

    for (const cookieName of cookieNames) {
        response.cookies.set(cookieName, "", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: 0,
        });
    }

    return response;
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const POST = withRequestLogging(
    "POST",
    "/api/auth/logout",
    handlePOST
);
