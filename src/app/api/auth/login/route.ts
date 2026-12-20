import { NextRequest, NextResponse } from "next/server";
import {
    authenticateUser,
    authenticateInitialEmployee,
} from "@/features/auth/login-service";

import {
    createAccessToken,
    createInitialLoginToken,
    createPasswordChangeToken,
} from "@/lib/auth/jwt";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 로그인 API
 *
 * POST /api/auth/login
 *
 * - 기존 가입 사용자 로그인 인증
 * - 로그인 실패 및 계정 잠금 상태 처리
 * - 미가입 사원 최초 로그인 인증
 * - 인증 유형에 따른 JWT 발급 및 HttpOnly 쿠키 저장
 *
 * 로그인 실패 횟수 관리 및 계정 잠금 처리는
 * 인증 Service에서 수행합니다.
 *
 * API에서는 인증 Service의 반환 결과에 따라
 * HTTP 상태 코드 및 응답 메시지를 결정합니다.
 */
async function handlePOST(request: NextRequest) {
    try {

        /**
         * 로그인 요청 데이터 조회
         *
         * 잘못된 JSON 형식은 null로 처리하여
         * 필수 입력값 검증 단계에서 차단합니다.
         */
        const body = await request.json().catch(() => null);

        const loginId = body?.loginId;
        const password = body?.password;

        /**
         * 필수 입력값 검증
         *
         * - 로그인 아이디 문자열 여부 확인
         * - 비밀번호 문자열 여부 확인
         * - 필수 입력값 존재 여부 확인
         *
         * 로그인 아이디는 앞뒤 공백을 제거하지만,
         * 비밀번호는 입력한 원본 값을 그대로 사용합니다.
         */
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

        /**
         * 기존 가입 사용자 인증
         *
         * 인증 Service에서 다음 항목을 처리합니다.
         *
         * - 사용자 존재 여부 확인
         * - 계정 활성 상태 확인
         * - 계정 잠금 상태 확인
         * - 일시적 잠금 만료 처리
         * - 비밀번호 검증
         * - 로그인 실패 횟수 관리
         * - 계정 잠금 처리
         * - 로그인 성공 시 잠금 정보 초기화
         */
        const authenticationResult = await authenticateUser(
            loginId.trim(),
            password
        );

        /**
         * 영구 잠금 계정 처리
         *
         * 일반 사용자 및 시스템 관리 부서 사용자의
         * 로그인 실패 횟수가 제한에 도달한 경우입니다.
         *
         * 비밀번호 변경, 본인인증 비밀번호 재설정 또는
         * 관리자의 잠금 해제를 통해 잠금을 해제할 수 있습니다.
         *
         * 잠금 상태에서는 JWT를 발급하지 않습니다.
         */
        if (authenticationResult.status === "ACCOUNT_LOCKED") {
            return NextResponse.json(
                {
                    success: false,
                    code: "ACCOUNT_LOCKED",
                    message:
                        "계정이 잠겼습니다. 비밀번호 찾기 또는 관리자에게 문의해 주세요.",
                },
                {
                    status: 423,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 일시적 잠금 계정 처리
         *
         * ADMIN 계정의 로그인 실패 횟수가
         * 제한에 도달한 경우입니다.
         *
         * 잠금 만료 여부 및 자동 해제 처리는
         * 인증 Service에서 수행합니다.
         *
         * API 응답에는 구체적인 잠금 만료 일시나
         * 남은 잠금 시간을 포함하지 않습니다.
         */
        if (
            authenticationResult.status ===
            "ACCOUNT_TEMPORARILY_LOCKED"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    code: "ACCOUNT_TEMPORARILY_LOCKED",
                    message:
                        "로그인 실패 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.",
                },
                {
                    status: 423,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 기존 가입 사용자 인증 실패 처리
         *
         * - 비밀번호 불일치
         * - 비활성 계정
         * - 인증 처리 중 사용자 인증 정보 변경 등
         *
         * 구체적인 인증 실패 원인은 외부에 노출하지 않습니다.
         *
         * 기존 가입 사용자의 인증에 실패한 경우
         * 미가입 사원 최초 로그인 인증을 수행하지 않습니다.
         */
        if (
            authenticationResult.status ===
            "INVALID_CREDENTIALS"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    code: "INVALID_CREDENTIALS",
                    message:
                        "아이디 또는 비밀번호가 올바르지 않습니다.",
                },
                {
                    status: 401,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 기존 가입 사용자 로그인 성공 처리
         *
         * 인증 Service에서 인증에 성공한 경우에만
         * 사용자 정보를 사용하여 JWT를 발급합니다.
         */
        if (authenticationResult.status === "SUCCESS") {

            const user = authenticationResult.user;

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
         *
         * 기존 가입 사용자 계정이 존재하지 않는 경우에만
         * 최초 로그인 사원 인증을 수행합니다.
         *
         * 기존 가입 사용자의 비밀번호 불일치,
         * 계정 비활성화 또는 계정 잠금 상태에서는
         * 최초 로그인 인증으로 넘어갈 수 없습니다.
         */
        if (authenticationResult.status === "USER_NOT_FOUND") {

            const employee = await authenticateInitialEmployee(
                loginId.trim(),
                password
            );

            if (employee) {

                // 최초 로그인 전용 JWT 생성
                const token =
                    await createInitialLoginToken(employee);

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
        }

        /**
         * 최종 로그인 인증 실패
         *
         * 기존 가입 사용자 계정이 존재하지 않고
         * 최초 로그인 사원 인증에도 실패한 경우입니다.
         *
         * 사용자 계정 존재 여부를 구분할 수 없도록
         * 기존 가입 사용자 인증 실패와 동일한
         * HTTP 상태 코드 및 메시지를 반환합니다.
         */
        return NextResponse.json(
            {
                success: false,
                code: "INVALID_CREDENTIALS",
                message:
                    "아이디 또는 비밀번호가 올바르지 않습니다.",
            },
            {
                status: 401,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );
    } catch (error) {

        // 서버 내부 오류 기록
        logger.error("로그인 API 오류", error, { module: "AUTH" });

        return NextResponse.json(
            {
                success: false,
                message: "로그인 처리 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const POST = withRequestLogging(
    "POST",
    "/api/auth/login",
    handlePOST
);
