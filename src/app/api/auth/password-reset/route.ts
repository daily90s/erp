import { NextRequest, NextResponse } from "next/server";
import { resetPassword } from "@/features/auth/password-reset-service";
import {
    PASSWORD_VALIDATION_MESSAGE,
} from "@/lib/validation";
import {
    publishAuthInvalidatedEvent,
} from "@/lib/events/event-bus";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 비밀번호 재설정 API
 *
 * POST /api/auth/password-reset
 *
 * - 동일 출처 요청 여부 확인
 * - JSON 요청 형식 검증
 * - 비밀번호 찾기용 본인인증 세션 조회
 * - 본인인증 요청 ID 및 새 비밀번호 검증
 * - 본인인증 요청 ID와 인증 세션 일치 여부 확인
 * - 본인인증 세션 사용 및 비밀번호 변경
 * - 사용자 인증 버전 증가
 * - 기존 로그인 세션 무효화 이벤트 발행
 * - 비밀번호 찾기용 본인인증 세션 쿠키 제거
 *
 * 비밀번호 재설정 이후 자동 로그인하지 않습니다.
 * 변경된 비밀번호로 다시 로그인해야 합니다.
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
         * 비밀번호 재설정 요청 데이터 조회
         *
         * - 본인인증 요청 ID 및 새 비밀번호만 입력받음
         * - 사용자 ID, 사원 ID 및 인증 버전 입력 차단
         * - 본인인증 요청 ID는 인증 세션 일치 검증에 사용
         * - 실제 대상 사용자는 서버의 인증 세션을 기준으로 결정
         */
        const body: unknown =
            await request.json().catch(() => null);

        if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body) ||
            Object.keys(body).some(
                (key) =>
                    key !== "identityVerificationId" &&
                    key !== "newPassword"
            ) ||
            !("identityVerificationId" in body) ||
            typeof body.identityVerificationId !== "string" ||
            !/^[a-f0-9]{32}$/.test(
                body.identityVerificationId
            ) ||
            !("newPassword" in body) ||
            typeof body.newPassword !== "string"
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
         * 비밀번호 재설정 서비스 실행
         *
         * - 본인인증 세션 재검증
         * - 본인인증 요청 ID 및 세션 토큰 일치 여부 확인
         * - 새 비밀번호 정책 검증
         * - 기존 비밀번호 재사용 방지
         * - 본인인증 세션 사용 처리
         * - 비밀번호 해시 변경
         * - 사용자 인증 버전 증가
         *
         * 서비스 반환 시점에는 DB 트랜잭션이
         * 정상적으로 완료된 상태입니다.
         */
        const result = await resetPassword(
            sessionToken,
            body.identityVerificationId,
            body.newPassword
        );

        /**
         * 기존 로그인 세션 무효화 이벤트 발행
         *
         * - 비밀번호 재설정 대상 사용자에게만 발행
         * - 변경된 인증 버전 전달
         * - Redis Pub/Sub 및 SSE 공통 모듈 사용
         *
         * 이벤트 발행에 실패하더라도 이미 완료된
         * 비밀번호 재설정 결과에는 영향을 주지 않습니다.
         */
        try {
            await publishAuthInvalidatedEvent(
                result.userId,
                result.authVersion
            );

        } catch (error) {
            logger.error("비밀번호 재설정 인증 무효화 이벤트 발행 오류", error, { module: "AUTH" });
        }

        /**
         * 비밀번호 재설정 성공 응답
         *
         * - 사용자 ID 및 인증 버전 반환하지 않음
         * - 자동 로그인 처리하지 않음
         */
        const response = NextResponse.json(
            {
                success: true,
                message: "비밀번호가 정상적으로 재설정되었습니다. 변경된 비밀번호로 다시 로그인해 주세요.",
            },
            {
                status: 200,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

        /**
         * 사용 완료된 비밀번호 찾기용 세션 쿠키 제거
         *
         * - 쿠키 생성 시 사용한 경로와 동일하게 설정
         * - maxAge 0을 사용하여 즉시 만료 처리
         */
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

    } catch (error) {
        const message =
            error instanceof Error
                ? error.message
                : "";

        /**
         * 본인인증 세션 유효성 검증 실패
         *
         * - 본인인증 요청 ID 불일치
         * - 인증 세션 만료
         * - 이미 사용된 인증 세션
         * - 사용자 인증 버전 불일치
         * - 사용자 및 사원 상태 변경
         */
        if (message === "PASSWORD_RESET_UNAUTHORIZED") {
            const response = NextResponse.json(
                {
                    success: false,
                    message: "본인인증 정보가 유효하지 않습니다. 본인인증을 다시 진행해 주세요.",
                },
                {
                    status: 401,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );

            // 유효하지 않은 본인인증 세션 쿠키 제거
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
         * 새 비밀번호 유효성 검증 실패
         *
         * - 공통 비밀번호 정책 위반
         * - 현재 비밀번호 재사용
         *
         * 유효한 본인인증 세션은 유지하여
         * 새 비밀번호를 다시 입력할 수 있도록 합니다.
         */
        if (
            message === PASSWORD_VALIDATION_MESSAGE ||
            message ===
            "현재 비밀번호와 다른 비밀번호를 입력해 주세요."
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message,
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
         * 동시 비밀번호 변경 충돌 처리
         *
         * - 다른 비밀번호 변경 요청이 먼저 완료된 경우
         * - 기존 인증 버전으로 재설정할 수 없는 경우
         */
        if (message === "PASSWORD_RESET_CONFLICT") {
            const response = NextResponse.json(
                {
                    success: false,
                    message: "계정 인증 정보가 변경되었습니다. 본인인증을 다시 진행해 주세요.",
                },
                {
                    status: 409,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );

            // 기존 비밀번호 찾기용 인증 세션 쿠키 제거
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
         * 사용자 인증 버전 최대 범위 초과 처리
         */
        if (
            message ===
            "PASSWORD_RESET_AUTH_VERSION_LIMIT"
        ) {
            logger.error("비밀번호 재설정 실패: 사용자 인증 버전 최대 범위 초과", undefined, { module: "AUTH" });

            return NextResponse.json(
                {
                    success: false,
                    message: "비밀번호를 재설정하지 못했습니다. 관리자에게 문의해 주세요.",
                },
                {
                    status: 500,
                    headers: {
                        "Cache-Control": "no-store",
                    },
                }
            );
        }

        /**
         * 예상하지 못한 비밀번호 재설정 오류 처리
         *
         * - 내부 오류 정보 노출 방지
         * - 비밀번호 및 본인인증 정보 로그 출력 방지
         */
        logger.error("비밀번호 재설정 오류", error, { module: "AUTH" });

        return NextResponse.json(
            {
                success: false,
                message: "비밀번호 재설정 중 오류가 발생했습니다.",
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
    "/api/auth/password-reset",
    handlePOST
);
