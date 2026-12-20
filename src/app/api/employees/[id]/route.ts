import {
    isBuiltinCode,
} from "@/features/common-codes/policy";
import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import {
    EmployeeServiceError,
    updateEmployee,
    deleteEmployee,
} from "@/features/employees/service";
import {
    requirePermission,
    requireAnyPermission,
} from "@/lib/permissions/api-permission";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 사원 수정 API
 *
 * PUT /api/employees/{id}
 *
 * - HR_EMPLOYEE_UPDATE_BASIC: 기본 사원 정보 수정
 * - HR_EMPLOYEE_UPDATE_ALL: 개인정보를 포함한 전체 사원 정보 수정
 *
 * @param request - HTTP 요청 객체
 * @param context - 사원 ID를 포함한 경로 파라미터
 */
async function handlePUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 사원 수정 권한 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. 기본 수정 또는 전체 수정 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requireAnyPermission([
            "HR_EMPLOYEE_UPDATE_BASIC",
            "HR_EMPLOYEE_UPDATE_ALL",
        ]);

        if (!auth.success) {
            return auth.response;
        }

        // 개인정보 수정 권한 확인
        const canUpdatePersonal =
            auth.effectivePermissions.permissions.includes(
                "HR_EMPLOYEE_UPDATE_ALL"
            );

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
        const body = await request.json().catch(() => null);

        // 요청 데이터 형식 검사
        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 요청 데이터입니다.",
                },
                { status: 400 }
            );
        }

        const employeeNumber = body.employee_number;
        const employeeName = body.employee_name;
        const departmentId = body.department_id;
        const email = body.email;
        const mobilePhone = body.mobile_phone;
        const birthDate = body.birth_date;
        const hireDate = body.hire_date;
        const employmentStatus = body.employment_status;

        /**
         * 개인정보 수정 권한 검사
         *
         * 기본 수정 권한만 보유한 사용자가
         * 개인정보를 전달한 경우 전체 수정 요청을 차단합니다.
         */
        if (
            !canUpdatePersonal &&
            (
                email !== undefined ||
                mobilePhone !== undefined ||
                birthDate !== undefined
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "개인정보 수정 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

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
            // 업무에서 지원하는 영문 재직 상태 코드만 허용
            !isBuiltinCode(
                "EMPLOYMENT_STATUS",
                employmentStatus
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사원 수정 정보를 확인해주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * Service 호출
         *
         * 개인정보가 전달되지 않은 경우 undefined를 유지하여
         * 기존 DB 값이 변경되지 않도록 처리합니다.
         */
        const employee = await updateEmployee(
            employeeId,
            employeeNumber.trim(),
            employeeName.trim(),
            departmentId,
            email === undefined
                ? undefined
                : email?.trim() || null,
            mobilePhone === undefined
                ? undefined
                : mobilePhone?.trim() || null,
            birthDate === undefined
                ? undefined
                : birthDate || null,
            hireDate,
            employmentStatus.trim(),
            canUpdatePersonal,
            auth.user.userId
        );

        return NextResponse.json({
            success: true,
            data: employee,
        });

    } catch (error) {
        if (error instanceof EmployeeServiceError) {
            return NextResponse.json({ success: false, message: error.message }, { status: error.status });
        }
        logger.error("사원 수정 오류", error, { module: "EMPLOYEES" });

        // Service 개인정보 수정 권한 위반 처리
        if (
            error instanceof Error &&
            error.message === "PERSONAL_UPDATE_FORBIDDEN"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "개인정보 수정 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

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
 * 로그인 인증 및 사원 삭제 권한이 있는 사용자만 삭제할 수 있습니다.
 *
 * @param request - HTTP 요청 객체
 * @param context - URL에서 전달된 사원 ID
 * @returns 삭제 결과
 */
async function handleDELETE(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 사원 삭제 권한 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. HR_EMPLOYEE_DELETE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("HR_EMPLOYEE_DELETE");

        if (!auth.success) {
            return auth.response;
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
        const employee = await deleteEmployee(employeeId, auth.user.userId);

        // 삭제 결과 반환
        return NextResponse.json({
            success: true,
            message: "사원이 삭제되었습니다.",
            data: employee,
        });

    } catch (error) {
        if (error instanceof EmployeeServiceError) {
            return NextResponse.json({ success: false, message: error.message }, { status: error.status });
        }
        logger.error("사원 삭제 오류", error, { module: "EMPLOYEES" });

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

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const PUT = withRequestLogging(
    "PUT",
    "/api/employees/[id]",
    handlePUT
);

export const DELETE = withRequestLogging(
    "DELETE",
    "/api/employees/[id]",
    handleDELETE
);
