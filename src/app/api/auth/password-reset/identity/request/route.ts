import { NextRequest, NextResponse } from "next/server";
import {
    createPasswordResetIdentityVerification,
} from "@/features/identity-verification/service";
import {
    normalizeLoginId,
    validateLoginId,
    LOGIN_ID_VALIDATION_MESSAGE,
} from "@/lib/validation";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 비밀번호 찾기용 본인인증 요청 API
 *
 * POST /api/auth/password-reset/identity/request
 *
 * - 동일 출처 요청 여부 확인
 * - JSON 요청 형식 검증
 * - 로그인 ID 정규화 및 유효성 검증
 * - 비밀번호 찾기용 본인인증 세션 생성
 * - 본인인증 세션 토큰을 HttpOnly 쿠키에 저장
 * - 본인인증 요청 ID 및 만료 일시 반환
 *
 * 정식 로그인 JWT 및 최초 로그인 JWT 없이
 * 사용할 수 있는 비밀번호 찾기 전용 API입니다.
 */
async function handlePOST(request: NextRequest) {
    try {
        /**
         * 동일 출처 요청 여부 확인
         *
         * - 외부 사이트에서의 요청 방지
         * - CSRF 공격 방어
         */
        const origin = request.headers.get("origin");

        if (origin !== request.nextUrl.origin) {
            return NextResponse.json(
                {
                    success: false,
                    message: "허용되지 않은 요청입니다.",
                },
                {
                    status: 403,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 요청 Content-Type 검증
         *
         * - application/json 형식만 허용
         * - charset 등 추가 속성은 제외하고 비교
         */
        const contentType = request.headers
            .get("content-type")
            ?.split(";")[0]
            .trim()
            .toLowerCase();

        if (contentType !== "application/json") {
            return NextResponse.json(
                {
                    success: false,
                    message: "지원하지 않는 요청 형식입니다.",
                },
                {
                    status: 415,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 요청 데이터 조회
         *
         * - JSON 파싱 실패 처리
         * - 객체 형식 여부 확인
         * - 허용된 요청 필드만 사용
         */
        const body: unknown =
            await request.json().catch(() => null);

        if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body) ||
            Object.keys(body).some(
                (key) => key !== "loginId"
            ) ||
            !("loginId" in body) ||
            typeof body.loginId !== "string"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않은 요청 데이터입니다.",
                },
                {
                    status: 400,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 로그인 ID 정규화 및 유효성 검증
         *
         * - 공통 로그인 ID 정책 적용
         */
        const loginId = normalizeLoginId(body.loginId);

        if (!validateLoginId(loginId)) {
            return NextResponse.json(
                {
                    success: false,
                    message: LOGIN_ID_VALIDATION_MESSAGE,
                },
                {
                    status: 400,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 비밀번호 찾기용 본인인증 세션 생성
         *
         * - PASSWORD_RESET 인증 목적 사용
         * - 사용자 인증 버전 저장
         * - 계정 존재 여부를 응답에 노출하지 않음
         */
        const {
            identityVerificationId,
            sessionToken,
            expireDt,
        } = await createPasswordResetIdentityVerification(
            loginId
        );

        /**
         * 본인인증 요청 성공 응답
         *
         * - 본인인증 요청 ID 및 만료 일시 반환
         * - 사용자 ID 및 사원 ID 반환하지 않음
         * - 세션 토큰은 응답 데이터에 포함하지 않음
         */
        const response = NextResponse.json(
            {
                success: true,
                data: {
                    identityVerificationId,
                    expireDt,
                },
            },
            {
                status: 201,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

        /**
         * 비밀번호 찾기 전용 본인인증 세션 쿠키 설정
         *
         * - 회원가입용 identity_session과 분리
         * - JavaScript에서 세션 토큰 접근 방지
         * - 운영 환경에서 HTTPS 연결만 허용
         * - DB 본인인증 세션과 동일한 만료 일시 적용
         * - 비밀번호 찾기 관련 API 경로로 사용 범위 제한
         */
        response.cookies.set(
            "password_reset_identity_session",
            sessionToken,
            {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax",
                path: "/api/auth/password-reset",
                expires: expireDt,
            }
        );

        return response;

    } catch (error) {
        /**
         * 본인인증 요청 생성 오류 처리
         *
         * - 내부 오류 상세 정보 노출 방지
         * - 개인정보 및 세션 토큰 로그 출력 방지
         */
        logger.error("비밀번호 찾기 본인인증 요청 생성 오류", error, { module: "AUTH" });

        return NextResponse.json(
            {
                success: false,
                message: "본인인증 요청을 생성하지 못했습니다.",
            },
            {
                status: 500,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const POST = withRequestLogging(
    "POST",
    "/api/auth/password-reset/identity/request",
    handlePOST
);
