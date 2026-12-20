import { NextResponse } from "next/server";
import { logger } from "@/lib/logging/logger";
import { withRequestLogging } from "@/lib/logging/request-logger";
import {
    getUsers,
    createUser,
} from "@/features/users/service";
import { requirePermission } from "@/lib/permissions/api-permission";
import {
    normalizeLoginId,
    validateLoginId,
    validatePassword,
    LOGIN_ID_VALIDATION_MESSAGE,
    PASSWORD_VALIDATION_MESSAGE,
} from "@/lib/validation";

/**
 * 사용자 목록 조회 API
 *
 * GET /api/users
 *
 * - 사용자 계정 목록 조회
 * - 연결된 사원 정보 포함
 * - 사용자별 권한 정보 포함
 * - 비밀번호 해시는 반환하지 않음
 * - 로그인 인증 및 사용자 조회 권한 필요
 */
async function handleGET() {
    try {
        /**
         * 공통 인증 및 사용자 조회 권한 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. SYS_USER_READ 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("SYS_USER_READ");

        if (!auth.success) {
            return auth.response;
        }

        const users = await getUsers();

        return NextResponse.json({
            success: true,
            data: users,
        });
    } catch (error) {
        logger.error(
            "사용자 목록 조회 실패:",
            error,
            { module: "USERS" }
        );

        return NextResponse.json(
            {
                success: false,
                message: "사용자 목록 조회 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 사용자 등록 API
 *
 * POST /api/users
 *
 * - 사원 ID, 로그인 ID, 비밀번호 입력
 * - 필수값 검증
 * - 로그인 ID 정규화 및 유효성 검사
 * - 비밀번호 유효성 검사
 * - 서비스 계층에서 비밀번호 해시 처리
 * - 기본 USER 권한 자동 부여
 * - 로그인 인증 및 사용자 등록 권한 필요
 */
async function handlePOST(request: Request) {
    try {
        /**
         * 공통 인증 및 사용자 등록 권한 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. SYS_USER_CREATE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("SYS_USER_CREATE");

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 사용자 등록 요청 데이터 조회
         */
        const body = await request.json().catch(() => null);

        const employee_id = body?.employee_id;
        const login_id = body?.login_id;
        const password = body?.password;

        /**
         * 필수값 및 데이터 타입 검증
         */
        if (
            !Number.isInteger(employee_id) ||
            employee_id <= 0 ||
            typeof login_id !== "string" ||
            typeof password !== "string"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사원 ID, 로그인 ID, 비밀번호를 확인해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 로그인 ID 정규화
         *
         * - 영문 대문자를 소문자로 변환
         */
        const normalizedLoginId = normalizeLoginId(login_id);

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
         * - bcrypt 최대 입력 길이 제한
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
         * 사용자 계정 등록
         */
        // 캐시 버전 변경 감사 정보에는 인증된 요청자의 사원 ID를 전달합니다.
        const createdUser = await createUser(
            employee_id,
            normalizedLoginId,
            password,
            auth.user.employeeId
        );

        /**
         * 사용자 등록 성공 응답
         */
        return NextResponse.json(
            {
                success: true,
                message: "사용자가 등록되었습니다.",
                data: createdUser,
            },
            { status: 201 }
        );

    } catch (error) {
        /**
         * Prisma UNIQUE 제약조건 위반 처리
         *
         * - 이미 등록된 사원 계정
         * - 이미 사용 중인 로그인 ID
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
         * 사용자 등록 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case LOGIN_ID_VALIDATION_MESSAGE:
                case PASSWORD_VALIDATION_MESSAGE:
                    return NextResponse.json(
                        {
                            success: false,
                            message: error.message,
                        },
                        { status: 400 }
                    );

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
                    logger.error(
                        "기본 USER 권한 설정 오류:",
                        error,
                        { module: "USERS" }
                    );

                    return NextResponse.json(
                        {
                            success: false,
                            message: "기본 권한 설정에 문제가 있습니다.",
                        },
                        { status: 500 }
                    );
            }
        }

        /**
         * 기타 사용자 등록 오류 처리
         */
        logger.error(
            "사용자 등록 실패:",
            error,
            { module: "USERS" }
        );

        return NextResponse.json(
            {
                success: false,
                message: "사용자 등록 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/users",
    handleGET
);
export const POST = withRequestLogging(
    "POST",
    "/api/users",
    handlePOST
);
