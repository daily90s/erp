// ADMIN 이외의 응답에서는 시스템 관리 설정값을 제외합니다.
function visibleDepartment<T extends { is_system_mgr: boolean }>(department: T, isAdmin: boolean) {
    if (isAdmin) return department;
    const visible: Partial<T> = { ...department };
    delete visible.is_system_mgr;
    return visible as Omit<T, "is_system_mgr">;
}

import { NextResponse } from "next/server";
import {
    getDepartments,
    createDepartment,
    getDepartmentReferences,
} from "@/features/departments/service";
import { Prisma } from "@/generated/prisma/client";
import {
    requirePermission,
    requireBasicReadPermission,
} from "@/lib/permissions/api-permission";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 부서 목록 조회 API
 *
 * 요청 URL에서 검색어를 추출하여 서비스 계층에 전달합니다.
 * 로그인 인증 및 부서 조회 권한이 있는 사용자만 조회할 수 있습니다.
 *
 * @param request - HTTP 요청 객체
 * @returns 부서 목록 조회 결과
 */
/**
 * 부서 목록 조회 API
 *
 * GET /api/departments
 * - 부서 관리용 목록 조회
 * - 메뉴 접근 권한 및 상세 조회 권한 필요
 *
 * GET /api/departments?mode=reference
 * - 기본 참조 목록 조회
 * - 기본 조회 권한 필요
 * - 업무에 필요한 기본 컬럼만 반환
 *
 * @param request - HTTP 요청 객체
 * @returns 부서 목록 조회 결과
 */
async function handleGET(request: Request) {
    try {
        // 요청 URL에서 조회 모드 및 검색 조건 추출
        const { searchParams } = new URL(request.url);
        const mode = searchParams.get("mode");
        const keyword = searchParams.get("keyword")?.trim() ?? "";

        // 지원하지 않는 조회 모드 차단
        if (mode !== null && mode !== "reference") {
            return NextResponse.json(
                {
                    success: false,
                    message: "지원하지 않는 조회 방식입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 기본 참조 조회
         *
         * 메뉴 접근 권한과 독립적으로
         * 기본 조회 권한을 검사합니다.
         */
        if (mode === "reference") {
            const auth =
                await requireBasicReadPermission("ORG_DEPARTMENT_READ");

            if (!auth.success) {
                return auth.response;
            }

            // 기본 참조 컬럼만 조회
            const departments =
                await getDepartmentReferences();

            return NextResponse.json({
                success: true,
                data: departments,
            });
        }

        /**
         * 관리용 부서 조회
         *
         * 기존 메뉴 접근 권한 및
         * 상세 기능 권한 검사 방식을 유지합니다.
         */
        const auth =
            await requirePermission("ORG_DEPARTMENT_READ");

        if (!auth.success) {
            return auth.response;
        }

        // 관리용 부서 목록 조회
        const departments = await getDepartments(keyword);

        return NextResponse.json({
            success: true,
            data: departments.map(department => visibleDepartment(department, auth.effectivePermissions.roles.includes("ADMIN"))),
        });

    } catch (error) {
        // 서버 콘솔에 오류 기록
        logger.error("부서 목록 조회 오류", error, { module: "DEPARTMENTS" });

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
 * 로그인 인증 및 부서 등록 권한이 있는 사용자만 등록할 수 있습니다.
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
async function handlePOST(request: Request) {
    try {
        /**
         * 공통 인증 및 부서 등록 권한 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. ORG_DEPARTMENT_CREATE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth =
            await requirePermission("ORG_DEPARTMENT_CREATE");

        if (!auth.success) {
            return auth.response;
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
            useYn,
            auth.user.userId,
        );

        // 등록 성공 시 생성된 부서 정보와 HTTP 201 반환
        return NextResponse.json(
            {
                success: true,
                data: visibleDepartment(department, auth.effectivePermissions.roles.includes("ADMIN")),
            },
            { status: 201 }
        );

    } catch (error) {
        // DB 오류 등 등록 처리 중 발생한 오류 기록
        logger.error("부서 등록 오류", error, { module: "DEPARTMENTS" });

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

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/departments",
    handleGET
);

export const POST = withRequestLogging(
    "POST",
    "/api/departments",
    handlePOST
);
