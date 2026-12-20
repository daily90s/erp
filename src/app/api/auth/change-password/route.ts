import { NextRequest, NextResponse } from "next/server";
import {
    getAuthenticatedUser,
    getPasswordChangeAuthenticatedUser,
} from "@/lib/auth/api-auth";
import { changePassword } from "@/features/auth/password-change-service";
import { publishAuthInvalidatedEvent } from "@/lib/events/event-bus";
import { PASSWORD_VALIDATION_MESSAGE } from "@/lib/validation";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";


/**
 * 비밀번호 변경 API 공통 응답 헤더
 *
 * - 인증 관련 응답 캐싱 방지
 * - 브라우저 및 중간 캐시 서버에 응답 저장 방지
 * - 정상 응답 및 오류 응답에 동일하게 적용
 */
const PASSWORD_CHANGE_RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
};

/**
 * 비밀번호 변경 허용 요청 속성
 *
 * 현재 비밀번호와 새로운 비밀번호만 전달받으며,
 * 사용자 ID, 사원 ID 및 인증 버전 등의 정보는
 * 클라이언트에서 전달받지 않습니다.
 */
const PASSWORD_CHANGE_ALLOWED_FIELDS = new Set([
    "currentPassword",
    "newPassword",
    "authenticationType",
]);

/**
 * 비밀번호 변경 API 공통 오류 처리
 *
 * - 사용자 인증 오류 처리
 * - 비밀번호 유효성 검사 오류 처리
 * - 동시 비밀번호 변경 요청 충돌 처리
 * - 인증 버전 최대값 초과 오류 처리
 * - 예상하지 못한 서버 오류 처리
 * - 내부 시스템 오류 정보 노출 방지
 *
 * @param error 발생한 오류
 * @returns HTTP 오류 응답
 */
function handlePasswordChangeError(
    error: unknown
): NextResponse {

    /**
     * 서비스 계층 오류 처리
     */
    if (error instanceof Error) {
        switch (error.message) {

            /**
             * 사용자 인증 오류
             *
             * - 사용자 계정이 존재하지 않는 경우
             * - 사용자 계정이 비활성화된 경우
             * - API 인증 이후 인증 버전이 변경된 경우
             */
            case "PASSWORD_CHANGE_UNAUTHORIZED":
                return NextResponse.json(
                    {
                        success: false,
                        message: "유효하지 않거나 만료된 인증 정보입니다.",
                    },
                    {
                        status: 401,
                        headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                    }
                );

            /**
             * 비밀번호 유효성 검사 오류
             *
             * - 현재 비밀번호 미입력
             * - 현재 비밀번호 불일치
             * - 현재 비밀번호와 동일한 비밀번호 사용
             * - 새로운 비밀번호 생성 정책 불충족
             *
             * 현재 비밀번호 불일치는 로그인 인증 실패가
             * 아닌 입력값 검증 실패이므로 400을 반환합니다.
             */
            case "현재 비밀번호를 입력해 주세요.":
            case "현재 비밀번호가 일치하지 않습니다.":
            case "현재 비밀번호와 다른 비밀번호를 입력해 주세요.":
            case PASSWORD_VALIDATION_MESSAGE:
                return NextResponse.json(
                    {
                        success: false,
                        message: error.message,
                    },
                    {
                        status: 400,
                        headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                    }
                );

            /**
             * 비밀번호 변경 요청 충돌
             *
             * 사용자 정보 조회 이후 다른 요청에서
             * 비밀번호 또는 계정 상태가 변경된 경우입니다.
             *
             * 클라이언트에서는 현재 인증 상태를
             * 다시 확인할 수 있도록 처리합니다.
             */
            case "PASSWORD_CHANGE_CONFLICT":
                return NextResponse.json(
                    {
                        success: false,
                        message: "계정의 인증 정보가 변경되었습니다. 로그인 상태를 다시 확인해 주세요.",
                    },
                    {
                        status: 409,
                        headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                    }
                );

            /**
             * 인증 버전 최대값 초과 오류
             *
             * 인증 버전의 임의 초기화 및
             * MySQL INT 범위 초과를 방지합니다.
             *
             * 내부 인증 버전 관리 정보는
             * 클라이언트에 노출하지 않습니다.
             */
            case "PASSWORD_CHANGE_AUTH_VERSION_LIMIT":
                logger.error("[Password Change API] 인증 버전 최대값 도달", undefined, { module: "AUTH" });

                return NextResponse.json(
                    {
                        success: false,
                        message: "비밀번호 변경 중 문제가 발생했습니다.",
                    },
                    {
                        status: 500,
                        headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                    }
                );
        }
    }

    /**
     * 예상하지 못한 서버 오류 처리
     *
     * 비밀번호 및 비밀번호 해시 등의 민감정보가
     * 오류 로그에 포함되지 않도록 요청 데이터와
     * 오류 객체 전체를 기록하지 않습니다.
     *
     * 상세한 시스템 오류 정보는
     * 클라이언트 응답에 포함하지 않습니다.
     */
    logger.error("[Password Change API] 비밀번호 변경 처리 오류", error, { module: "AUTH" });

    return NextResponse.json(
        {
            success: false,
            message: "비밀번호 변경 중 오류가 발생했습니다.",
        },
        {
            status: 500,
            headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
        }
    );
}

/**
 * 현재 로그인한 사용자의 비밀번호 변경
 *
 * POST /api/auth/change-password
 *
 * - 요청 출처 및 Content-Type 검증
 * - 공통 JWT 인증 검사
 * - 사용자 계정 활성 상태 및 인증 버전 확인
 * - 요청 데이터 객체 및 허용 속성 검증
 * - 현재 비밀번호 및 새로운 비밀번호 검증
 * - 현재 비밀번호 bcrypt 검증
 * - 동일 비밀번호 사용 방지
 * - 새로운 비밀번호 해시 생성
 * - 비밀번호 변경 및 인증 버전 증가
 * - 공통 감사 메타데이터 기록
 * - Redis/SSE 인증 무효화 이벤트 발행
 * - 기존 인증 쿠키 제거
 * - 비밀번호 변경 결과 반환
 *
 * 비밀번호 변경은 별도의 메뉴 접근 권한이나
 * 상세 기능 권한을 요구하지 않습니다.
 *
 * 인증된 사용자는 자신의 비밀번호만 변경할 수 있습니다.
 */
async function handlePOST(request: NextRequest) {
    try {

        /**
         * 요청 출처 검증
         *
         * 브라우저에서 전달한 Origin 헤더를
         * 현재 요청 URL의 Origin과 비교합니다.
         *
         * 동일한 Origin에서 발생한 요청만 허용하여
         * 외부 사이트에서 인증 쿠키를 이용한
         * 비밀번호 변경 요청을 방지합니다.
         *
         * Origin이 존재하지 않는 요청도 허용하지 않습니다.
         */
        const origin = request.headers.get("origin");

        if (
            !origin ||
            origin !== request.nextUrl.origin
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "허용되지 않은 요청입니다.",
                },
                {
                    status: 403,
                    headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 요청 Content-Type 검증
         *
         * 비밀번호 변경 요청은 JSON 형식만 허용합니다.
         *
         * charset 등의 추가 설정이 포함될 수 있으므로
         * 세미콜론을 기준으로 미디어 타입을 분리합니다.
         *
         * HTML Form 등 다른 형식으로 전달되는
         * 비밀번호 변경 요청은 허용하지 않습니다.
         */
        const contentType = request.headers
            .get("content-type")
            ?.split(";")[0]
            ?.trim()
            .toLowerCase();

        if (contentType !== "application/json") {
            return NextResponse.json(
                {
                    success: false,
                    message: "지원하지 않는 요청 형식입니다.",
                },
                {
                    status: 415,
                    headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 비밀번호 변경 요청 데이터 조회
         *
         * 외부 요청 데이터는 검증되기 전까지
         * unknown 타입으로 취급합니다.
         *
         * 잘못된 JSON 요청은 null로 처리하여
         * HTTP 400 응답을 반환합니다.
         */
        const body: unknown =
            await request.json().catch(() => null);

        /**
         * 요청 데이터 객체 검증
         *
         * - null 불허
         * - 배열 불허
         * - 문자열 및 숫자 등 원시 타입 불허
         */
        if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "비밀번호 변경 요청이 올바르지 않습니다.",
                },
                {
                    status: 400,
                    headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 비밀번호 변경 허용 속성 검증
         *
         * 현재 비밀번호와 새로운 비밀번호 이외의
         * 속성이 포함된 요청은 거부합니다.
         *
         * 사용자 ID, 사원 ID 및 인증 버전 등을
         * 클라이언트가 임의로 지정하지 못하도록 합니다.
         */
        const hasInvalidField = Object.keys(body).some(
            (field) =>
                !PASSWORD_CHANGE_ALLOWED_FIELDS.has(field)
        );

        if (hasInvalidField) {
            return NextResponse.json(
                {
                    success: false,
                    message: "허용되지 않은 요청 정보가 포함되어 있습니다.",
                },
                {
                    status: 400,
                    headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 현재 비밀번호 요청 데이터 검증
         *
         * 속성 존재 여부 및 문자열 타입을 확인합니다.
         *
         * 실제 비밀번호 입력값 검증과 bcrypt 검증은
         * 서비스 계층에서 수행합니다.
         */
        if (
            !("currentPassword" in body) ||
            typeof body.currentPassword !== "string"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "현재 비밀번호를 입력해 주세요.",
                },
                {
                    status: 400,
                    headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 새로운 비밀번호 요청 데이터 검증
         *
         * 속성 존재 여부 및 문자열 타입을 확인합니다.
         *
         * 실제 비밀번호 생성 정책 검증은
         * 서비스 계층에서 수행합니다.
         */
        if (
            !("newPassword" in body) ||
            typeof body.newPassword !== "string"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "새로운 비밀번호를 입력해 주세요.",
                },
                {
                    status: 400,
                    headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 비밀번호 변경 인증 유형 확인
         *
         * - NORMAL: 정식 로그인 사용자
         * - PASSWORD_CHANGE_REQUIRED: 강제 비밀번호 변경 사용자
         *
         * 기존 일반 비밀번호 변경 요청과의 호환성을 위해
         * 인증 유형을 생략하면 NORMAL로 처리합니다.
         */
        const authenticationType =
            "authenticationType" in body
                ? body.authenticationType
                : "NORMAL";

        /**
         * 허용된 인증 유형 검증
         *
         * 클라이언트에서 임의의 인증 유형을
         * 전달하는 경우 요청을 거부합니다.
         */
        if (
            authenticationType !== "NORMAL" &&
            authenticationType !== "PASSWORD_CHANGE_REQUIRED"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않은 인증 유형입니다.",
                },
                {
                    status: 400,
                    headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 요청 목적에 따른 사용자 인증
         *
         * 인증 유형별로 지정된 인증 쿠키만 사용하며,
         * 다른 인증 유형으로 자동 전환하지 않습니다.
         *
         * 클라이언트가 인증 유형을 지정하더라도
         * 실제 JWT 및 DB 인증 상태 검증은 반드시 수행합니다.
         */
        const authenticatedUser =
            authenticationType === "PASSWORD_CHANGE_REQUIRED"
                ? await getPasswordChangeAuthenticatedUser()
                : await getAuthenticatedUser();

        /**
         * 사용자 인증 실패 처리
         */
        if (!authenticatedUser) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않거나 만료된 인증 정보입니다.",
                },
                {
                    status: 401,
                    headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 현재 로그인 사용자의 비밀번호 변경
         *
         * - 서버에서 인증된 사용자 ID 사용
         * - 서버에서 검증된 인증 버전 사용
         * - 현재 비밀번호 및 새로운 비밀번호 검증
         * - 사용자 인증 상태 재검증
         * - 조건부 UPDATE를 통한 동시 변경 방지
         * - 비밀번호 변경 및 인증 버전 증가
         * - 변경자 사원 ID 및 변경 일시 기록
         *
         * 실제 DB 변경은 서비스 계층에서 수행합니다.
         *
         * 비밀번호는 입력한 원본 값 그대로 전달하며
         * trim 등의 정규화 처리를 수행하지 않습니다.
         */
        const result = await changePassword(
            authenticatedUser.userId,
            authenticatedUser.authVersion,
            body.currentPassword,
            body.newPassword
        );

        /**
         * 인증 무효화 이벤트 발행
         *
         * 반드시 비밀번호 변경 및 인증 버전 증가가
         * DB에 정상적으로 반영된 이후 수행합니다.
         *
         * 서비스에서 반환한 사용자 ID와 새로운
         * 인증 버전을 사용하여 이벤트를 발행합니다.
         *
         * 현재 서버의 이전 인증 버전 SSE 연결을
         * 무효화하고 Redis 이벤트를 통해 다른 서버의
         * SSE 연결에도 인증 변경 사실을 전달합니다.
         *
         * 이벤트 발행 실패가 이미 완료된
         * 비밀번호 변경 작업의 실패로 이어지지 않도록
         * 별도의 예외 처리를 적용합니다.
         */
        try {
            await publishAuthInvalidatedEvent(
                result.userId,
                result.authVersion
            );

        } catch (error) {
            logger.error("[Password Change API] 인증 무효화 이벤트 처리 오류", error, { module: "AUTH" });
        }

        /**
         * 비밀번호 변경 성공 응답 생성
         *
         * 사용자 ID, 인증 버전 및 비밀번호 해시 등의
         * 내부 인증 정보는 반환하지 않습니다.
         *
         * 클라이언트에서는 성공 메시지를 표시한 후
         * 사용자가 확인하면 로그인 화면으로 이동합니다.
         */
        const response = NextResponse.json(
            {
                success: true,
                message: "비밀번호가 정상적으로 변경되었습니다. 보안을 위해 모든 로그인 세션이 종료됩니다. 변경된 비밀번호로 다시 로그인해 주세요.",
            },
            {
                status: 200,
                headers: PASSWORD_CHANGE_RESPONSE_HEADERS,
            }
        );

        /**
         * 기존 사용자 인증 쿠키 제거
         *
         * 기존 로그아웃 API와 동일한 설정을 사용합니다.
         *
         * 비밀번호 변경으로 DB 인증 버전이 증가하였으므로
         * 기존 JWT는 이미 서버에서 사용할 수 없습니다.
         *
         * 현재 요청을 수행한 브라우저의 인증 쿠키도
         * 함께 제거하여 재로그인을 유도합니다.
         *
         * 다른 브라우저 및 기기에 저장된 기존 JWT는
         * DB 인증 버전 검증을 통해 무효화됩니다.
         */
            // 비밀번호 변경 완료 후 사용자 인증 쿠키 제거
        const cookieNames = [
                "access_token",
                "password_change_token",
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

    } catch (error) {

        /**
         * 비밀번호 변경 오류 처리
         */
        return handlePasswordChangeError(error);
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const POST = withRequestLogging(
    "POST",
    "/api/auth/change-password",
    handlePOST
);
