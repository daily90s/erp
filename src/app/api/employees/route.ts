import {
    isBuiltinCode,
} from "@/features/common-codes/policy";
import { NextResponse } from "next/server";

import {
    EmployeeServiceError,
    getEmployees,
    createEmployee,
    getEmployeeReferences,
} from "@/features/employees/service";

import { Prisma } from "@/generated/prisma/client";

import {
    requirePermission,
    requireAnyPermission,
    requireBasicReadPermission,
} from "@/lib/permissions/api-permission";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 사원 목록 조회 API
 *
 * GET /api/employees
 * - 사원 관리용 목록 조회
 * - 메뉴 접근 권한 및 상세 조회 권한 필요
 * - 회원가입 상태 검색 지원
 * - 보유한 조회 권한에 따라 개인정보 및 로그인 ID 반환 범위 결정
 *
 * GET /api/employees?mode=reference
 * - 기본 사원 참조 목록 조회
 * - 메뉴 접근 권한과 독립적으로 기본 조회 권한 검사
 * - 사원 관리 메뉴 및 상위 메뉴 활성 상태 확인
 * - 업무에 필요한 최소 컬럼만 반환
 *
 * @param request - HTTP 요청 객체
 * @returns 사원 목록 조회 결과
 */
async function handleGET(request: Request) {

    try {

        // 요청 URL에서 조회 모드 및 검색 조건 추출
        const { searchParams } = new URL(request.url);

        const mode = searchParams.get("mode");

        const keyword =
            searchParams.get("keyword")?.trim() ?? "";

        // 지원하지 않는 조회 모드 차단
        if (
            mode !== null &&
            mode !== "reference"
        ) {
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
         * - 메뉴 접근 권한과 독립적으로 검사
         * - 메뉴 및 상위 메뉴가 활성 상태여야 함
         * - 개인정보를 제외한 최소 컬럼만 반환
         */
        if (mode === "reference") {

            const auth =
                await requireBasicReadPermission(
                    "HR_EMPLOYEE_READ_BASIC"
                );

            if (!auth.success) {
                return auth.response;
            }

            const employees =
                await getEmployeeReferences();

            return NextResponse.json({
                success: true,
                data: employees,
            });
        }

        /**
         * 관리용 사원 조회 권한 검사
         *
         * - 사원 관리 메뉴 접근 권한 필요
         * - 기본 조회 또는 전체 조회 권한 필요
         */
        const auth = await requireAnyPermission([
            "HR_EMPLOYEE_READ_BASIC",
            "HR_EMPLOYEE_READ_ALL",
        ]);

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 개인정보 조회 허용 여부 확인
         *
         * - 서버에서 산출한 유효 권한 기준
         * - 클라이언트 요청값으로 결정하지 않음
         */
        const includePersonal =
            auth.effectivePermissions.permissions.includes(
                "HR_EMPLOYEE_READ_ALL"
            );

        // 관리용 조회에서만 회원가입 상태 검색 조건을 적용합니다.
        const registrationStatus =
            searchParams.get("registrationStatus") ?? "ALL";

        if (
            registrationStatus !== "ALL" &&
            registrationStatus !== "Y" &&
            registrationStatus !== "N"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "지원하지 않는 가입 상태입니다.",
                },
                { status: 400 }
            );
        }

        // 권한에 따른 사원 정보 조회
        const employees = await getEmployees(
            keyword,
            includePersonal,
            registrationStatus
        );

        // 조회 결과 반환
        return NextResponse.json({
            success: true,
            data: employees,
        });

    } catch (error) {
        if (error instanceof EmployeeServiceError) {
            return NextResponse.json({ success: false, message: error.message }, { status: error.status });
        }

        // 사원 목록 조회 오류 기록
        logger.error("사원 목록 조회 오류", error, { module: "EMPLOYEES" });

        return NextResponse.json(
            {
                success: false,
                message: "사원 목록 조회 실패",
            },
            { status: 500 }
        );
    }
}

/**
 * 사원 등록 API
 *
 * POST /api/employees
 *
 * 로그인 인증 및 사원 등록 권한이 있는 사용자만 등록할 수 있습니다.
 *
 * @param request - HTTP 요청 객체
 * @returns 등록된 사원 정보
 */
async function handlePOST(request: Request) {

    try {

        /**
         * 공통 인증 및 사원 등록 권한 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. HR_EMPLOYEE_CREATE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth =
            await requirePermission("HR_EMPLOYEE_CREATE");

        if (!auth.success) {
            return auth.response;
        }

        // 요청 데이터 추출
        const body = await request.json();

        const employeeNumber = body.employee_number;
        const employeeName = body.employee_name;
        const departmentId = body.department_id;
        const email = body.email;
        const mobilePhone = body.mobile_phone;
        const birthDate = body.birth_date;
        const hireDate = body.hire_date;
        const employmentStatus = body.employment_status;

        /**
         * 입력값 유효성 검사
         *
         * 1. 사번 및 사원명 필수 입력 확인
         * 2. 최대 길이 확인
         * 3. 부서 ID 유효성 확인
         * 4. 이메일 및 연락처 확인
         * 5. 생년월일 형식 및 실제 날짜 확인
         * 6. 입사일 및 재직 상태 확인
         */
        if (
            typeof employeeNumber !== "string" ||
            typeof employeeName !== "string" ||
            !employeeNumber.trim() ||
            !employeeName.trim() ||
            employeeNumber.trim().length > 20 ||
            employeeName.trim().length > 100 ||
            !Number.isSafeInteger(departmentId) ||
            departmentId <= 0 ||
            (email != null &&
                (
                    typeof email !== "string" ||
                    email.length > 255
                )) ||
            (mobilePhone != null &&
                (
                    typeof mobilePhone !== "string" ||
                    mobilePhone.length > 20
                )) ||
            (birthDate != null && birthDate !== "" &&
                (
                    typeof birthDate !== "string" ||
                    !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
                    !Number.isFinite(
                        Date.parse(`${birthDate}T00:00:00Z`)
                    ) ||
                    new Date(`${birthDate}T00:00:00Z`)
                        .toISOString()
                        .slice(0, 10) !== birthDate
                )) ||
            typeof hireDate !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(hireDate) ||
            !Number.isFinite(
                Date.parse(`${hireDate}T00:00:00Z`)
            ) ||
            new Date(`${hireDate}T00:00:00Z`)
                .toISOString()
                .slice(0, 10) !== hireDate ||
            typeof employmentStatus !== "string" ||
            !employmentStatus.trim() ||
            // 업무에서 지원하는 영문 재직 상태 코드만 허용
            !isBuiltinCode(
                "EMPLOYMENT_STATUS",
                employmentStatus
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사원 등록 정보를 확인해주세요.",
                },
                { status: 400 }
            );
        }

        // Service 호출
        const employee = await createEmployee(
            employeeNumber.trim(),
            employeeName.trim(),
            departmentId,
            email?.trim() || null,
            mobilePhone?.trim() || null,
            birthDate || null,
            hireDate,
            employmentStatus.trim(),
            auth.user.userId
        );

        // 등록 결과 반환
        return NextResponse.json(
            {
                success: true,
                data: employee,
            },
            { status: 201 }
        );

    } catch (error) {
        if (error instanceof EmployeeServiceError) {
            return NextResponse.json({ success: false, message: error.message }, { status: error.status });
        }

        // 사원 등록 오류 기록
        logger.error("사원 등록 오류", error, { module: "EMPLOYEES" });

        // Prisma 오류 처리
        if (
            error instanceof
            Prisma.PrismaClientKnownRequestError
        ) {

            switch (error.code) {

                // 사번 UNIQUE 제약조건 위반
                case "P2002":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "이미 등록된 사번입니다.",
                        },
                        { status: 409 }
                    );

                // 부서 FK 제약조건 위반
                case "P2003":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 부서입니다.",
                        },
                        { status: 409 }
                    );

                default:
                    break;
            }
        }

        // 그 외 오류 처리
        return NextResponse.json(
            {
                success: false,
                message: "사원 등록 실패",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/employees",
    handleGET
);

export const POST = withRequestLogging(
    "POST",
    "/api/employees",
    handlePOST
);
