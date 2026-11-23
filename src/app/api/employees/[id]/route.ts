import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import {
    updateEmployee,
    deleteEmployee,
} from "@/features/employees/service";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 사원 수정 API
 *
 * PUT /api/employees/{id}
 *
 * @param request - HTTP 요청 객체
 * @param context - 사원 ID를 포함한 경로 파라미터
 */
export async function PUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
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
         * ADMIN 권한이 없는 사용자는 사원 수정 불가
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

        // 수정할 사원 ID 추출
        const { id } = await context.params;
        const employeeId = Number(id);

        // 사원 ID 유효성 검사
        if (!Number.isSafeInteger(employeeId) || employeeId <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사원 ID입니다.",
                },
                { status: 400 }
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

        // 필수 입력값 및 데이터 유효성 검사
        if (
            typeof employeeNumber !== "string" ||
            !employeeNumber.trim() ||
            employeeNumber.trim().length > 20 ||
            typeof employeeName !== "string" ||
            !employeeName.trim() ||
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
                    message: "사원 수정 정보를 확인해주세요.",
                },
                { status: 400 }
            );
        }

        // Service 호출
        const employee = await updateEmployee(
            employeeId,
            employeeNumber.trim(),
            employeeName.trim(),
            departmentId,
            email?.trim() || null,
            mobilePhone?.trim() || null,
            birthDate || null,
            hireDate,
            employmentStatus.trim()
        );

        return NextResponse.json({
            success: true,
            data: employee,
        });

    } catch (error) {
        console.error("사원 수정 오류:", error);

        // Prisma 오류 처리
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
            switch (error.code) {
                case "P2002":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "이미 등록된 사번입니다.",
                        },
                        { status: 409 }
                    );

                case "P2025":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 사원입니다.",
                        },
                        { status: 404 }
                    );

                case "P2003":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 부서입니다.",
                        },
                        { status: 409 }
                    );
            }
        }

        return NextResponse.json(
            {
                success: false,
                message: "사원 수정 실패",
            },
            { status: 500 }
        );
    }
}

/**
 * 사원 정보 삭제 API
 *
 * DELETE /api/employees/{id}
 *
 * @param request - HTTP 요청 객체
 * @param context - URL에서 전달된 사원 ID
 * @returns 삭제 결과
 */
export async function DELETE(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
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
         * ADMIN 권한이 없는 사용자는 사원 삭제 불가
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

        // URL에서 사원 ID 추출
        const { id } = await context.params;
        const employeeId = Number(id);

        // 사원 ID 유효성 검사
        if (!Number.isSafeInteger(employeeId) || employeeId <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사원 ID입니다.",
                },
                { status: 400 }
            );
        }

        // Service 호출
        const employee = await deleteEmployee(employeeId);

        // 삭제 결과 반환
        return NextResponse.json({
            success: true,
            message: "사원이 삭제되었습니다.",
            data: employee,
        });

    } catch (error) {
        console.error("사원 삭제 오류:", error);

        // Prisma 오류 처리
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
            switch (error.code) {
                case "P2025":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 사원입니다.",
                        },
                        { status: 404 }
                    );

                case "P2003":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "다른 데이터와 연결되어 있어 삭제할 수 없습니다.",
                        },
                        { status: 409 }
                    );
            }
        }

        return NextResponse.json(
            {
                success: false,
                message: "사원 삭제 실패",
            },
            { status: 500 }
        );
    }
}