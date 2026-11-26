import { NextResponse } from "next/server";
import {
    getDepartments,
    createDepartment,
} from "@/features/departments/service";
import { Prisma } from "@/generated/prisma/client";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 부서 목록 조회 API
 *
 * 요청 URL에서 검색어를 추출하여 서비스 계층에 전달합니다.
 * 로그인 인증에 성공한 사용자만 조회할 수 있습니다.
 *
 * @param request - HTTP 요청 객체
 * @returns 부서 목록 조회 결과
 */
export async function GET(request: Request) {
    try {
        /**
         * 로그인 인증 검사
         *
         * 1. 공통 인증 함수 호출
         * 2. JWT 및 DB 사용자 활성 상태 검증
         * 3. 인증 실패 시 HTTP 401 반환
         */
        const user = await getAuthenticatedUser();

        if (!user) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                { status: 401 }
            );
        }

        // GET은 로그인 사용자 모두 조회 가능
        // ADMIN 역할 검사는 수행하지 않음

        // 요청 URL에서 검색 조건 추출
        const { searchParams } = new URL(request.url);
        const keyword = searchParams.get("keyword")?.trim() ?? "";

        // 서비스 계층을 호출하여 부서 목록 조회
        const departments = await getDepartments(keyword);

        // 조회 성공 시 부서 목록 반환
        return NextResponse.json({
            success: true,
            data: departments,
        });

    } catch (error) {
        // 서버 콘솔에 오류 기록
        console.error("부서 목록 조회 오류:", error);

        // 조회 실패 시 HTTP 500 응답
        return NextResponse.json(
            {
                success: false,
                message: "부서 목록 조회 실패",
            },
            { status: 500 }
        );
    }
}

/**
 * 부서 등록 API
 *
 * HTTP Method: POST
 * URL: /api/departments
 *
 * 프론트엔드에서 전달한 부서 코드와 부서명을 검증한 후
 * departments 테이블에 새로운 부서를 등록합니다.
 *
 * 로그인 인증 및 ADMIN 권한이 있는 사용자만 등록할 수 있습니다.
 *
 * 요청 JSON 예시:
 * {
 *   "department_code": "DEV",
 *   "department_name": "개발팀",
 *   "use_yn": "Y"
 * }
 *
 * @param request - 클라이언트에서 전달한 HTTP 요청
 * @returns 등록된 부서 정보가 포함된 JSON 응답
 */
export async function POST(request: Request) {
    try {
        /**
         * 로그인 인증 검사
         *
         * 1. 공통 인증 함수 호출
         * 2. JWT 및 DB 사용자 활성 상태 검증
         * 3. 인증 실패 시 HTTP 401 반환
         */
        const user = await getAuthenticatedUser();

        if (!user) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                { status: 401 }
            );
        }

        /**
         * 관리자 권한 검사
         *
         * ADMIN 권한이 없는 사용자는 부서 등록 불가
         * 권한 부족 시 HTTP 403 반환
         */
        const isAdmin = await hasRole(user.userId, "ADMIN");

        if (!isAdmin) {
            return NextResponse.json(
                {
                    success: false,
                    message: "해당 작업에 대한 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

        // 클라이언트에서 전달한 JSON 요청 본문 읽기
        const body = await request.json();

        // 요청 JSON에서 부서 코드, 부서명, 사용 여부 추출
        // 프론트엔드 page.tsx에서도 동일한 필드명을 사용해야 함
        const departmentCode = body.department_code;
        const departmentName = body.department_name;
        const useYn = body.use_yn;

        /**
         * 입력값 유효성 검사
         *
         * 1. 부서 코드와 부서명이 문자열인지 확인
         * 2. 공백을 제외하고 실제 입력값이 있는지 확인
         * 3. DB 컬럼의 최대 길이를 초과하지 않는지 확인
         * 4. 사용 여부가 Y 또는 N인지 확인
         *
         * department_code: VARCHAR(20)
         * department_name: VARCHAR(100)
         * use_yn: CHAR(1)
         */
        if (
            typeof departmentCode !== "string" ||
            typeof departmentName !== "string" ||
            !departmentCode.trim() ||
            !departmentName.trim() ||
            departmentCode.length > 20 ||
            departmentName.length > 100 ||
            (useYn !== "Y" && useYn !== "N")
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "부서 코드, 부서명 또는 사용 여부를 올바르게 입력해주세요.",
                },
                { status: 400 }
            );
        }

        // 서비스 계층을 호출하여 부서 등록
        // 앞뒤 공백을 제거한 값을 DB에 저장
        const department = await createDepartment(
            departmentCode.trim(),
            departmentName.trim(),
            useYn
        );

        // 등록 성공 시 생성된 부서 정보와 HTTP 201 반환
        return NextResponse.json(
            {
                success: true,
                data: department,
            },
            { status: 201 }
        );

    } catch (error) {
        // DB 오류 등 등록 처리 중 발생한 오류 기록
        console.error("부서 등록 오류:", error);

        /**
         * Prisma UNIQUE 제약조건 위반 처리
         *
         * P2002: 중복된 고유값 등록 시 발생하는 오류
         */
        if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "이미 등록된 부서 코드입니다.",
                },
                { status: 409 }
            );
        }

        // 그 외 등록 오류는 기존과 동일하게 HTTP 500 처리
        return NextResponse.json(
            {
                success: false,
                message: "부서 등록 실패",
            },
            { status: 500 }
        );
    }
}