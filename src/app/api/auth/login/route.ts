import { NextRequest, NextResponse } from "next/server";
import { authenticateUser } from "@/features/auth/service";
import { createAccessToken } from "@/lib/auth";

/**
 * 로그인 API
 *
 * POST /api/auth/login
 *
 * 사용자 인증 후 JWT를 HttpOnly 쿠키에 저장합니다.
 */
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { loginId, password } = body;

        // 필수 입력값 검증
        if (
            typeof loginId !== "string" ||
            typeof password !== "string" ||
            !loginId.trim() ||
            !password
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "아이디와 비밀번호를 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        // 사용자 인증
        const user = await authenticateUser(loginId.trim(), password);

        if (!user) {
            return NextResponse.json(
                {
                    success: false,
                    message: "아이디 또는 비밀번호가 올바르지 않습니다.",
                },
                { status: 401 }
            );
        }

        // JWT 생성
        const token = await createAccessToken(user);

        const response = NextResponse.json({
            success: true,
            message: "로그인에 성공했습니다.",
        });

        // JWT를 HttpOnly 쿠키에 저장
        response.cookies.set("access_token", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60, // 1시간
        });

        return response;
    } catch (error) {
        console.error("로그인 API 오류:", error);

        return NextResponse.json(
            {
                success: false,
                message: "로그인 처리 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}