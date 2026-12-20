import { NextRequest, NextResponse } from "next/server";
import {
    validatePasswordResetIdentityVerification,
} from "@/features/identity-verification/service";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 비밀번호 찾기용 본인인증 검증 API
 *
 * POST /api/auth/password-reset/identity/verify
 *
 * - 동일 출처 요청 여부 확인
 * - JSON 요청 형식 검증
 * - HttpOnly 쿠키에서 본인인증 세션 토큰 조회
 * - 본인인증 요청 ID 유효성 검증
 * - 포트원 본인인증 결과 검증
 * - 사용자 및 사원 정보 일치 여부 확인
 * - 사용자 인증 버전 일치 여부 확인
 * - 본인인증 검증 결과 반환
 */
async function handlePOST(request: NextRequest) {
    try {
        /**
         * 동일 출처 요청 여부 확인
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
         * 비밀번호 찾기용 본인인증 세션 토큰 조회
         *
         * - 회원가입용 identity_session은 사용하지 않음
         */
        const sessionToken = request.cookies.get(
            "password_reset_identity_session"
        )?.value;

        /**
         * 본인인증 세션 토큰 유효성 검증
         */
        if (
            !sessionToken ||
            !/^[a-f0-9]{64}$/.test(sessionToken)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효한 본인인증 세션이 존재하지 않습니다.",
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
         * 요청 데이터 조회 및 검증
         *
         * - 본인인증 요청 ID만 허용
         * - 사용자 ID 및 사원 ID는 입력받지 않음
         */
        const body: unknown =
            await request.json().catch(() => null);

        if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body) ||
            Object.keys(body).some(
                (key) => key !== "identityVerificationId"
            ) ||
            !("identityVerificationId" in body) ||
            typeof body.identityVerificationId !== "string" ||
            !/^[a-f0-9]{32}$/.test(
                body.identityVerificationId
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않은 본인인증 요청입니다.",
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
         * 비밀번호 찾기용 본인인증 세션 검증
         *
         * - PASSWORD_RESET 인증 목적 확인
         * - 포트원 본인인증 결과 조회
         * - 본인인증 대상 사원 정보 비교
         * - 사용자 활성 상태 및 인증 버전 확인
         * - 본인인증 상태를 VERIFIED로 변경
         */
        const result =
            await validatePasswordResetIdentityVerification(
                body.identityVerificationId,
                sessionToken
            );

        /**
         * 본인인증 검증 성공 응답
         *
         * - 비밀번호 재설정 화면에서 사용할 만료 일시 반환
         * - 사용자 및 사원 정보 반환하지 않음
         * - 비밀번호 재설정 완료까지 세션 쿠키 유지
         */
        return NextResponse.json(
            {
                success: true,
                message: "본인인증이 완료되었습니다.",
                data: {
                    expireDt: result.expireDt,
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
        /**
         * 본인인증 검증 실패 처리
         *
         * - 계정 존재 여부 및 사원 정보 불일치 사유 노출 방지
         * - 내부 오류 메시지를 클라이언트에 직접 반환하지 않음
         */
        const message =
            error instanceof Error
                ? error.message
                : "";

        /**
         * 본인인증 세션 만료 처리
         */
        if (message === "본인인증 유효시간이 만료되었습니다.") {
            const response = NextResponse.json(
                {
                    success: false,
                    message: "본인인증 유효시간이 만료되었습니다.",
                },
                {
                    status: 401,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );

            // 만료된 비밀번호 찾기용 세션 쿠키 제거
            response.cookies.set(
                "password_reset_identity_session",
                "",
                {
                    httpOnly: true,
                    secure: process.env.NODE_ENV === "production",
                    sameSite: "lax",
                    path: "/api/auth/password-reset",
                    maxAge: 0,
                }
            );

            return response;
        }

        /**
         * 본인인증 검증 실패
         *
         * - 계정 미존재
         * - 비활성 계정
         * - 사원 정보 불일치
         * - 인증 버전 불일치
         * - 유효하지 않은 인증 세션
         *
         * 동일한 오류 메시지를 반환합니다.
         */
        if (
            message ===
            "비밀번호 찾기 인증 정보를 확인할 수 없습니다." ||
            message ===
            "본인인증이 완료되지 않았습니다." ||
            message ===
            "필수 본인인증 정보가 누락되었습니다." ||
            message ===
            "유효하지 않은 본인인증 완료 일시입니다."
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "비밀번호 찾기 인증 정보를 확인할 수 없습니다.",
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
         * 예상하지 못한 서버 및 외부 API 오류 처리
         */
        logger.error("비밀번호 찾기 본인인증 검증 오류", error, { module: "AUTH" });

        return NextResponse.json(
            {
                success: false,
                message: "본인인증 검증 중 오류가 발생했습니다.",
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
    "/api/auth/password-reset/identity/verify",
    handlePOST
);
