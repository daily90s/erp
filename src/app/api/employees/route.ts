import { NextResponse } from "next/server";
import {
    getEmployees,
    createEmployee,
} from "@/features/employees/service";
import { Prisma } from "@/generated/prisma/client";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 사원 목록 조회 API
 *
 * GET /api/employees
 *
 * @returns 사원 목록 및 소속 부서 정보
 */
export async function GET() {
    try {
        /**
         * 공통 로그인 인증 검사
         *
         * JWT 유효성 및 DB 사용자 활성 상태 확인
         * 인증 실패 시 HTTP 401 반환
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

        // Service 호출
        const employees = await getEmployees();

        // 조회 결과 반환
        return NextResponse.json({
            success: true,
            data: employees,
        });

    } catch (error) {
        // 사원 목록 조회 오류 기록
        console.error("사원 목록 조회 오류:", error);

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
 * @param request - HTTP 요청 객체
 * @returns 등록된 사원 정보
 */
export async function POST(request: Request) {
    try {
        /**
         * 공통 로그인 인증 검사
         *
         * JWT 유효성 및 DB 사용자 활성 상태 확인
         * 인증 실패 시 HTTP 401 반환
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
         * ADMIN 권한이 없는 사용자는 사원 등록 불가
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
                (typeof email !== "string" || email.length > 255)) ||
            (mobilePhone != null &&
                (typeof mobilePhone !== "string" || mobilePhone.length > 20)) ||
            (birthDate != null && birthDate !== "" &&
                (
                    typeof birthDate !== "string" ||
                    !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
                    !Number.isFinite(Date.parse(`${birthDate}T00:00:00Z`)) ||
                    new Date(`${birthDate}T00:00:00Z`)
                        .toISOString()
                        .slice(0, 10) !== birthDate
                )) ||
            typeof hireDate !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(hireDate) ||
            !Number.isFinite(Date.parse(`${hireDate}T00:00:00Z`)) ||
            new Date(`${hireDate}T00:00:00Z`)
                .toISOString()
                .slice(0, 10) !== hireDate ||
            typeof employmentStatus !== "string" ||
            !employmentStatus.trim() ||
            employmentStatus.trim().length > 20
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
            employmentStatus.trim()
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
        // 사원 등록 오류 기록
        console.error("사원 등록 오류:", error);

        // Prisma 오류 처리
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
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