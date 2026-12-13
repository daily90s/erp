import { NextRequest, NextResponse } from "next/server";
import {
    authenticateUser,
    authenticateInitialEmployee,
} from "@/features/auth/service";

import {
    createAccessToken,
    createInitialLoginToken,
    createPasswordChangeToken,
} from "@/lib/auth";

/**
 * 로그인 API
 *
 * POST /api/auth/login
 *
 * - 기존 가입 사용자 로그인 인증
 * - 미가입 사원 최초 로그인 인증
 * - 인증 유형에 따른 JWT 발급 및 HttpOnly 쿠키 저장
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

        // 기존 가입 사용자 인증
        const user = await authenticateUser(
            loginId.trim(),
            password
        );

        /**
         * 기존 가입 사용자 로그인 처리
         */
        if (user) {

            /**
             * 강제 비밀번호 변경 대상 사용자 처리
             *
             * - 정식 로그인 JWT를 발급하지 않음
             * - 비밀번호 변경 전용 JWT 발급
             * - 기존 인증 쿠키 제거
             * - 비밀번호 변경 화면으로 이동하기 위한 인증 유형 반환
             */
            if (user.passwordChangeRequired) {

                const token =
                    await createPasswordChangeToken(user);

                const response = NextResponse.json({
                    success: true,
                    message: "비밀번호 변경이 필요합니다.",
                    loginType: "PASSWORD_CHANGE_REQUIRED",
                });

                response.cookies.set(
                    "password_change_token",
                    token,
                    {
                        httpOnly: true,
                        secure: process.env.NODE_ENV === "production",
                        sameSite: "lax",
                        path: "/",
                        maxAge: 60 * 10,
                    }
                );

                // 기존 인증 쿠키 제거
                response.cookies.delete("access_token");
                response.cookies.delete("initial_login_token");
                response.cookies.delete("identity_session");

                return response;
            }

            // 정식 로그인 JWT 생성
            const token = await createAccessToken(user);

            const response = NextResponse.json({
                success: true,
                message: "로그인에 성공했습니다.",
                loginType: "NORMAL",
            });

            // 정식 로그인 JWT를 HttpOnly 쿠키에 저장
            response.cookies.set("access_token", token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax",
                path: "/",
                maxAge: 60 * 60, // 1시간
            });

            // 다른 인증 목적의 기존 쿠키 제거
            response.cookies.delete("initial_login_token");
            response.cookies.delete("identity_session");
            response.cookies.delete("password_change_token");

            return response;
        }

        /**
         * 미가입 사원 최초 로그인 인증
         */
        const employee = await authenticateInitialEmployee(
            loginId.trim(),
            password
        );

        if (employee) {
            // 최초 로그인 전용 JWT 생성
            const token = await createInitialLoginToken(employee);

            const response = NextResponse.json({
                success: true,
                message: "최초 로그인에 성공했습니다.",
                loginType: "INITIAL_LOGIN",
            });

            // 최초 로그인 전용 JWT를 HttpOnly 쿠키에 저장
            response.cookies.set("initial_login_token", token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax",
                path: "/",
                maxAge: 60 * 10, // 10분
            });

            // 다른 인증 목적의 기존 쿠키 제거
            response.cookies.delete("access_token");
            response.cookies.delete("identity_session");
            response.cookies.delete("password_change_token");

            return response;
        }

        // 기존 사용자 및 최초 로그인 사원 인증 실패
        return NextResponse.json(
            {
                success: false,
                message: "아이디 또는 비밀번호가 올바르지 않습니다.",
            },
            { status: 401 }
        );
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