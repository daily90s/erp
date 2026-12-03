import { NextRequest, NextResponse } from "next/server";
import { verifyInitialLoginToken } from "@/lib/auth";
import { registerUser } from "@/features/users/service";
import { validateConsents } from "@/features/terms/service";
import {
    normalizeLoginId,
    validateLoginId,
    validatePassword,
    LOGIN_ID_VALIDATION_MESSAGE,
    PASSWORD_VALIDATION_MESSAGE,
} from "@/features/auth/validation";

/**
 * 사원 직접 회원가입 API
 *
 * POST /api/auth/register
 *
 * - 최초 로그인 전용 JWT 검증
 * - 본인인증 세션 토큰 조회
 * - 회원가입 입력 정보 유효성 검사
 * - 로그인 ID 정규화 및 공통 유효성 검사
 * - 비밀번호 공통 유효성 검사
 * - 약관 유형 및 버전 검증
 * - 필수 약관 동의 여부 검증
 * - 필수 사원 기본정보 입력값 검증
 * - 사용자 계정 생성 및 회원가입 상태 변경
 * - 사원 기본정보 저장
 * - 약관 동의 이력 저장
 * - 본인인증 세션 사용 처리
 * - 회원가입 완료 후 임시 인증 쿠키 제거
 */
export async function POST(request: NextRequest) {
    try {
        /**
         * 최초 로그인 전용 JWT 조회
         */
        const initialLoginToken =
            request.cookies.get("initial_login_token")?.value;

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
         * 본인인증 세션 토큰 조회
         */
        const sessionToken =
            request.cookies.get("identity_session")?.value;

        if (!sessionToken) {
            return NextResponse.json(
                {
                    success: false,
                    message: "본인인증이 필요합니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 회원가입 요청 데이터 조회
         */
        const body = await request.json().catch(() => null);

        const loginId = body?.loginId;
        const password = body?.password;
        const passwordConfirm = body?.passwordConfirm;

        /**
         * 약관 동의 정보 조회
         */
        const consents = body?.consents;

        /**
         * 사원 기본정보 조회
         *
         * - 이메일 및 주소는 필수 입력
         * - 휴대전화 번호는 요청 데이터에서 받지 않음
         */
        const personalEmail = body?.personalEmail;
        const postalCode = body?.postalCode;
        const address = body?.address;
        const addressDetail = body?.addressDetail;

        /**
         * 필수 계정 정보 입력값 검증
         */
        if (
            typeof loginId !== "string" ||
            typeof password !== "string" ||
            typeof passwordConfirm !== "string"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "회원가입 정보를 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 로그인 ID 정규화
         *
         * - 영문 대문자를 소문자로 변환
         */
        const normalizedLoginId = normalizeLoginId(loginId);

        /**
         * 로그인 ID 유효성 검사
         *
         * - 4~20자
         * - 영문 소문자 및 숫자만 허용
         */
        if (!validateLoginId(normalizedLoginId)) {
            return NextResponse.json(
                {
                    success: false,
                    message: LOGIN_ID_VALIDATION_MESSAGE,
                },
                { status: 400 }
            );
        }

        /**
         * 비밀번호 유효성 검사
         *
         * - 8~20자
         * - 영문, 숫자, 특수문자 필수 포함
         * - bcrypt 최대 처리 길이 제한
         */
        if (
            !validatePassword(password) ||
            Buffer.byteLength(password, "utf8") > 72
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: PASSWORD_VALIDATION_MESSAGE,
                },
                { status: 400 }
            );
        }

        /**
         * 비밀번호 확인
         */
        if (password !== passwordConfirm) {
            return NextResponse.json(
                {
                    success: false,
                    message: "비밀번호가 일치하지 않습니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 필수 사원 기본정보 입력값 타입 검증
         *
         * - 모든 항목은 문자열만 허용
         * - 누락된 항목 및 잘못된 데이터 타입 차단
         * - 세부 유효성 검사는 서비스에서 처리
         */
        if (
            typeof personalEmail !== "string" ||
            typeof postalCode !== "string" ||
            typeof address !== "string" ||
            typeof addressDetail !== "string"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사원 기본정보를 모두 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 필수 사원 기본정보 입력 여부 검증
         *
         * - 빈 문자열 및 공백만 입력한 경우 차단
         */
        if (
            !personalEmail.trim() ||
            !postalCode.trim() ||
            !address.trim() ||
            !addressDetail.trim()
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사원 기본정보를 모두 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 약관 동의 정보 검증
         *
         * - 약관 데이터 형식 검증
         * - 약관 유형 및 버전 검증
         * - 중복 및 누락 약관 검증
         * - 필수 약관 동의 여부 검증
         * - SMS 및 이메일 수신 동의 정보 검증
         */
        const validatedConsents = validateConsents(consents);

        /**
         * 사원 직접 회원가입 처리
         *
         * - 최초 로그인 JWT에서 검증된 사원 정보 사용
         * - 본인인증 세션 검증
         * - 약관 동의 정보 전달
         * - 계정 생성 및 회원가입 상태 변경
         * - 사원 기본정보 저장
         * - 약관 동의 이력 저장
         * - 본인인증 세션 사용 처리
         *
         * 모든 DB 변경은 서비스 계층에서
         * 하나의 트랜잭션으로 처리
         */
        const user = await registerUser(
            initialLoginPayload.employeeId,
            initialLoginPayload.employeeNumber,
            sessionToken,
            normalizedLoginId,
            password,
            validatedConsents.consents,
            {
                personalEmail,
                postalCode,
                address,
                addressDetail,
            }
        );

        /**
         * 회원가입 성공 응답
         */
        const response = NextResponse.json(
            {
                success: true,
                message: "회원가입이 완료되었습니다.",
                data: {
                    loginId: user.login_id,
                },
            },
            { status: 201 }
        );

        /**
         * 회원가입 완료 후 임시 인증 쿠키 제거
         */
        response.cookies.delete("initial_login_token");
        response.cookies.delete("identity_session");

        // 응답 캐싱 방지
        response.headers.set("Cache-Control", "no-store");

        return response;

    } catch (error) {
        /**
         * Prisma UNIQUE 제약조건 위반 처리
         *
         * - 동시 요청에 의한 중복 계정 생성 방지
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2002"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "이미 등록된 계정 또는 사용 중인 아이디입니다.",
                },
                { status: 409 }
            );
        }

        /**
         * 회원가입 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case "약관 동의 정보가 올바르지 않습니다.":
                case "약관 동의 정보 형식이 올바르지 않습니다.":
                case "유효하지 않은 약관 유형입니다.":
                case "중복된 약관 동의 정보가 존재합니다.":
                case "약관 버전이 변경되었습니다. 화면을 새로고침해 주세요.":
                case "누락된 약관 동의 정보가 존재합니다.":
                case "필수 약관에 모두 동의해 주세요.":
                case "유효하지 않은 로그인 ID입니다.":
                case "유효하지 않은 비밀번호입니다.":
                case LOGIN_ID_VALIDATION_MESSAGE:
                case PASSWORD_VALIDATION_MESSAGE:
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
                        { status: 400 }
                    );

                case "유효한 본인인증 세션이 존재하지 않습니다.":
                case "최초 로그인 사원 정보가 일치하지 않습니다.":
                case "본인인증 세션을 사용할 수 없습니다.":
                    return NextResponse.json(
                        {
                            success: false,
                            message: error.message,
                        },
                        { status: 401 }
                    );

                case "회원가입이 가능한 사원 상태가 아닙니다.":
                    return NextResponse.json(
                        {
                            success: false,
                            message: error.message,
                        },
                        { status: 403 }
                    );

                case "이미 사용 중인 로그인 ID입니다.":
                case "사용할 수 없는 로그인 ID입니다.":
                    return NextResponse.json(
                        {
                            success: false,
                            message: error.message,
                        },
                        { status: 409 }
                    );
                /**
                 * 기본 USER 권한 설정 오류
                 */
                case "기본 USER 권한을 사용할 수 없습니다.":
                    console.error("기본 USER 권한 설정 오류:", error);

                    return NextResponse.json(
                        {
                            success: false,
                            message: "기본 권한 설정에 문제가 있습니다.",
                        },
                        { status: 500 }
                    );
            }
        }

        console.error("회원가입 API 오류:", error);

        return NextResponse.json(
            {
                success: false,
                message: "회원가입 처리 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}