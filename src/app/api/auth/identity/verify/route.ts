import { NextRequest, NextResponse } from "next/server";
import { validateIdentityVerification } from "@/features/identity-verification/service";
import { verifyInitialLoginToken } from "@/lib/auth/jwt";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 본인인증 검증 API
 *
 * POST /api/auth/identity/verify
 *
 * - 최초 로그인 전용 JWT 조회 및 검증
 * - HttpOnly 쿠키에서 본인인증 세션 토큰 조회
 * - 본인인증 요청 ID 유효성 검사
 * - 본인인증 세션 및 포트원 인증 결과 검증
 * - 최초 로그인 사원과 본인인증 사원 일치 여부 확인
 * - 회원가입 가능 여부 확인
 * - 본인인증 검증 결과 반환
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
         * HttpOnly 쿠키에서 본인인증 세션 토큰 조회
         */
        const sessionToken =
            request.cookies.get("identity_session")?.value;

        // 본인인증 세션 존재 여부 확인
        if (!sessionToken) {
            return NextResponse.json(
                {
                    success: false,
                    message: "본인인증 세션이 존재하지 않습니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 요청 데이터 조회
         */
        const body = await request.json().catch(() => null);

        const identityVerificationId =
            body?.identityVerificationId;

        /**
         * 본인인증 요청 ID 유효성 검사
         */
        if (
            typeof identityVerificationId !== "string" ||
            !/^[a-f0-9]{32}$/.test(identityVerificationId)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않은 본인인증 요청 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 본인인증 세션 및 사원 정보 검증
         *
         * - 최초 로그인 JWT에서 검증된 사원 ID 사용
         * - 본인인증 요청 사원과 최초 로그인 사원 비교
         * - 포트원 본인인증 결과와 사원 정보 비교
         * - 재직 상태 및 회원가입 가능 여부 확인
         */
        const result = await validateIdentityVerification(
            identityVerificationId,
            sessionToken,
            initialLoginPayload.employeeId
        );

        /**
         * 본인인증 검증 성공 응답
         *
         * - 회원가입 완료 전까지 인증 세션 유지
         * - 사원 ID 및 세션 토큰은 클라이언트에 반환하지 않음
         */
        return NextResponse.json(
            {
                success: true,
                message: "본인인증이 완료되었습니다.",
                data: {
                    employeeName: result.employeeName,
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
        logger.error("본인인증 검증 오류", error, { module: "AUTH" });

        return NextResponse.json(
            {
                success: false,
                message: "본인인증 검증에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const POST = withRequestLogging(
    "POST",
    "/api/auth/identity/verify",
    handlePOST
);
