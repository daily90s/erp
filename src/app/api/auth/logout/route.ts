import { NextResponse } from "next/server";

/**
 * 로그아웃 API
 *
 * POST /api/auth/logout
 *
 * 브라우저에 저장된 인증 쿠키를 삭제합니다.
 */
export async function POST() {
    const response = NextResponse.json({
        success: true,
        message: "로그아웃되었습니다.",
    });

    response.cookies.set("access_token", "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
    });

    return response;
}