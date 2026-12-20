import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/api-auth";
import {
    getProfile,
    updateProfile,
} from "@/features/profile/service";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 내 정보 API 공통 응답 헤더
 *
 * - 개인정보가 포함된 응답 캐싱 방지
 * - 브라우저 및 중간 캐시 서버에 응답 저장 방지
 * - 정상 응답 및 오류 응답에 동일하게 적용
 */
const PROFILE_RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
};

/**
 * 내 정보 API 공통 오류 처리
 *
 * - 사용자 인증 오류 처리
 * - 사원 기본정보 연결 관계 오류 처리
 * - 개인정보 유효성 검사 오류 처리
 * - 예상하지 못한 서버 오류 처리
 * - 내부 시스템 오류 정보 노출 방지
 *
 * @param error 발생한 오류
 * @param defaultMessage 기본 오류 응답 메시지
 * @returns HTTP 오류 응답
 */
function handleProfileError(
    error: unknown,
    defaultMessage: string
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
             * - API 인증 이후 계정 상태가 변경된 경우
             */
            case "PROFILE_UNAUTHORIZED":
                return NextResponse.json(
                    {
                        success: false,
                        message: "사용할 수 없는 계정입니다.",
                    },
                    {
                        status: 401,
                        headers: PROFILE_RESPONSE_HEADERS,
                    }
                );

            /**
             * 사원 기본정보 연결 관계 오류
             *
             * - 사원 기본정보가 다른 사용자 계정과
             *   연결되어 있는 경우
             * - 잘못된 개인정보 조회 및 수정 방지
             * - 내부 데이터 연결 관계는 사용자에게 노출하지 않음
             */
            case "PROFILE_RELATION_INVALID":
                logger.error("[Profile API] 사원 기본정보 연결 관계 오류", undefined, { module: "PROFILE" });

                return NextResponse.json(
                    {
                        success: false,
                        message: "내 정보 처리 중 문제가 발생했습니다.",
                    },
                    {
                        status: 500,
                        headers: PROFILE_RESPONSE_HEADERS,
                    }
                );

            /**
             * 공통 개인정보 유효성 검사 오류
             *
             * - 회원가입과 동일한 검증 메시지 사용
             * - 입력 데이터 타입 및 필수 입력 여부 검증
             * - 이메일 및 주소 유효성 검사
             */
            case "사원 기본정보를 모두 입력해 주세요.":
            case "이메일을 입력해 주세요.":
            case "유효하지 않은 이메일입니다.":
            case "유효하지 않은 우편번호입니다.":
            case "기본 주소를 입력해 주세요.":
            case "기본 주소가 너무 깁니다.":
            case "상세 주소를 입력해 주세요.":
            case "상세 주소가 너무 깁니다.":
                return NextResponse.json(
                    {
                        success: false,
                        message: error.message,
                    },
                    {
                        status: 400,
                        headers: PROFILE_RESPONSE_HEADERS,
                    }
                );
        }
    }

    /**
     * 예상하지 못한 서버 오류 처리
     *
     * 개인정보가 오류 로그에 포함되지 않도록
     * 요청 데이터 및 오류 객체 전체를 기록하지 않습니다.
     *
     * 상세한 시스템 오류 정보는
     * 클라이언트 응답에 포함하지 않습니다.
     */
    logger.error("내 정보 처리 오류", error, { module: "PROFILE" });

    return NextResponse.json(
        {
            success: false,
            message: defaultMessage,
        },
        {
            status: 500,
            headers: PROFILE_RESPONSE_HEADERS,
        }
    );
}

/**
 * 현재 로그인한 사용자의 내 정보 조회
 *
 * GET /api/profile
 *
 * - 공통 JWT 인증 검사
 * - 사용자 계정 활성 상태 확인
 * - 인증된 사용자 ID 기준 내 정보 조회
 * - 사용자와 연결된 사원 및 소속 부서 정보 조회
 * - 개인 이메일 및 주소 정보 조회
 * - 로그인 ID 및 비밀번호 정보 반환 제외
 * - 개인정보 응답 캐싱 방지
 *
 * 내 정보 조회는 별도의 메뉴 접근 권한이나
 * 상세 기능 권한을 요구하지 않습니다.
 *
 * 인증된 사용자는 자신의 정보만 조회할 수 있습니다.
 */
async function handleGET() {
    try {

        /**
         * 현재 로그인 사용자 인증 검사
         *
         * - 인증 쿠키 조회
         * - JWT 서명 및 만료 시간 검증
         * - 사용자 계정 존재 여부 확인
         * - 사용자 계정 활성 상태 확인
         */
        const authenticatedUser =
            await getAuthenticatedUser();

        /**
         * 로그인 인증 실패 처리
         */
        if (!authenticatedUser) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                    headers: PROFILE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 현재 로그인 사용자의 내 정보 조회
         *
         * 요청 파라미터에서 사용자 ID 또는
         * 사원 ID를 전달받지 않습니다.
         *
         * 서버에서 인증된 사용자 ID를 기준으로
         * 조회 대상을 결정합니다.
         */
        const profile = await getProfile(
            authenticatedUser.userId
        );

        /**
         * 내 정보 조회 성공 응답
         */
        return NextResponse.json(
            {
                success: true,
                data: profile,
            },
            {
                status: 200,
                headers: PROFILE_RESPONSE_HEADERS,
            }
        );

    } catch (error) {

        /**
         * 내 정보 조회 오류 처리
         */
        return handleProfileError(
            error,
            "내 정보를 조회하지 못했습니다."
        );
    }
}

/**
 * 현재 로그인한 사용자의 개인정보 수정
 *
 * PUT /api/profile
 *
 * - 공통 JWT 인증 검사
 * - 사용자 계정 활성 상태 확인
 * - 인증된 사용자 ID 기준 개인정보 수정
 * - 요청 데이터 객체 및 속성 타입 검증
 * - 공통 개인정보 유효성 검사 적용
 * - 개인 이메일 및 주소 정보만 수정
 * - 사원 기본정보 생성 또는 갱신
 * - 공통 감사 메타데이터 기록
 * - 수정 완료된 내 정보 반환
 * - 개인정보 응답 캐싱 방지
 *
 * 사번, 사원명, 소속 부서, 입사일, 재직 상태,
 * 생년월일 및 휴대전화 번호는 수정하지 않습니다.
 *
 * 인증된 사용자는 자신의 개인정보만 수정할 수 있습니다.
 */
async function handlePUT(request: NextRequest) {
    try {

        /**
         * 현재 로그인 사용자 인증 검사
         */
        const authenticatedUser =
            await getAuthenticatedUser();

        /**
         * 로그인 인증 실패 처리
         */
        if (!authenticatedUser) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                    headers: PROFILE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 개인정보 수정 요청 데이터 조회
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
                    message: "개인정보 수정 요청이 올바르지 않습니다.",
                },
                {
                    status: 400,
                    headers: PROFILE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 수정 허용 속성 정의
         *
         * - 개인 이메일
         * - 우편번호
         * - 기본 주소
         * - 상세 주소
         *
         * 사용자 ID, 사원 ID 및 인사 정보 등
         * 허용되지 않은 속성이 포함된 요청은 거부합니다.
         */
        const allowedFields = new Set([
            "personalEmail",
            "postalCode",
            "address",
            "addressDetail",
        ]);

        /**
         * 수정 허용 속성 검증
         *
         * 클라이언트가 임의로 추가한 속성을
         * 개인정보 수정 서비스에 전달하지 않습니다.
         */
        const hasInvalidField = Object.keys(body).some(
            (field) => !allowedFields.has(field)
        );

        if (hasInvalidField) {
            return NextResponse.json(
                {
                    success: false,
                    message: "수정할 수 없는 정보가 포함되어 있습니다.",
                },
                {
                    status: 400,
                    headers: PROFILE_RESPONSE_HEADERS,
                }
            );
        }

        /**
         * 현재 로그인 사용자의 개인정보 수정
         *
         * - 서버에서 인증된 사용자 ID 사용
         * - 요청 데이터의 개인정보 유효성 검사
         * - 사용자 계정 활성 상태 재검증
         * - 사원 기본정보 연결 관계 검증
         * - 개인정보 생성 또는 수정
         *
         * 실제 DB 수정 및 수정 결과 조회는
         * 서비스 계층에서 하나의 트랜잭션으로 처리합니다.
         */
        const profile = await updateProfile(
            authenticatedUser.userId,
            body
        );

        /**
         * 개인정보 수정 성공 응답
         *
         * 수정 완료된 최신 내 정보를 반환하여
         * 클라이언트에서 별도의 재조회 없이
         * 화면 정보를 갱신할 수 있도록 합니다.
         */
        return NextResponse.json(
            {
                success: true,
                message: "개인정보가 저장되었습니다.",
                data: profile,
            },
            {
                status: 200,
                headers: PROFILE_RESPONSE_HEADERS,
            }
        );

    } catch (error) {

        /**
         * 개인정보 수정 오류 처리
         */
        return handleProfileError(
            error,
            "개인정보를 수정하지 못했습니다."
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/profile",
    handleGET
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/profile",
    handlePUT
);
