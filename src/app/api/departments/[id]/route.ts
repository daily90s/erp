import { NextResponse } from "next/server";
import {
    updateDepartment,
    deleteDepartment,
} from "@/features/departments/service";
import { Prisma } from "@/generated/prisma/client";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 부서 정보 수정 API
 *
 * PUT /api/departments/{id}
 *
 * @param request - HTTP 요청 객체
 * @param context - URL에서 전달된 부서 ID
 * @returns 수정된 부서 정보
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
         * ADMIN 권한이 없는 사용자는 수정 및 삭제 불가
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

        // URL에서 부서 ID 추출
        const { id } = await context.params;
        const departmentId = Number(id);

        // 부서 ID 유효성 검사
        if (!Number.isSafeInteger(departmentId) || departmentId <= 0) {
            return NextResponse.json(
                { success: false, message: "올바르지 않은 부서 ID입니다." },
                { status: 400 }
            );
        }

        // 요청 데이터 추출
        const body = await request.json();
        const departmentCode = body.department_code;
        const departmentName = body.department_name;
        const useYn = body.use_yn;

        /**
         * 입력값 유효성 검사
         *
         * 1. 부서 코드 및 부서명 문자열 확인
         * 2. 공백을 제외한 필수 입력값 확인
         * 3. DB 컬럼 최대 길이 확인
         * 4. 사용 여부 Y/N 확인
         */
        if (
            typeof departmentCode !== "string" ||
            typeof departmentName !== "string" ||
            !departmentCode.trim() ||
            !departmentName.trim() ||
            departmentCode.trim().length > 20 ||
            departmentName.trim().length > 100 ||
            (useYn !== "Y" && useYn !== "N")
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "부서 코드, 부서명 또는 사용 여부를 확인해주세요.",
                },
                { status: 400 }
            );
        }

        // Service 호출
        const department = await updateDepartment(
            departmentId,
            departmentCode.trim(),
            departmentName.trim(),
            useYn,
        );

        // 수정 결과 반환
        return NextResponse.json({
            success: true,
            data: department,
        });
    } catch (error) {
        // 부서 수정 오류 기록
        console.error("부서 수정 오류:", error);

        // Prisma 오류 처리
        if (error instanceof Prisma.PrismaClientKnownRequestError) {

            switch (error.code) {

                // UNIQUE 제약조건 위반
                case "P2002":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "이미 등록된 부서 코드입니다.",
                        },
                        { status: 409 }
                    );

                // 수정 대상 데이터가 존재하지 않는 경우
                case "P2025":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 부서입니다.",
                        },
                        { status: 404 }
                    );

                // 그 외 Prisma 오류
                default:
                    break;
            }
        }

        // 그 외 모든 오류 처리
        return NextResponse.json(
            {
                success: false,
                message: "부서 수정 실패",
            },
            { status: 500 }
        );
    }
}

/**
 * 부서 정보 삭제 API
 *
 * DELETE /api/departments/{id}
 *
 * @param request - HTTP 요청 객체
 * @param context - URL에서 전달된 부서 ID
 * @returns 삭제된 부서 정보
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
         * ADMIN 권한이 없는 사용자는 수정 및 삭제 불가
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

        // URL에서 삭제할 부서 ID 추출
        const { id } = await context.params;
        const departmentId = Number(id);

        // 부서 ID 유효성 검사
        if (!Number.isSafeInteger(departmentId) || departmentId <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 부서 ID입니다.",
                },
                { status: 400 }
            );
        }

        // Service 호출하여 부서 삭제
        const department = await deleteDepartment(departmentId);

        // 삭제 결과 반환
        return NextResponse.json({
            success: true,
            message: "부서 삭제 성공",
            data: department,
        });

    } catch (error) {
        // 부서 삭제 오류 기록
        console.error("부서 삭제 오류:", error);

        // Prisma 오류 처리
        if (error instanceof Prisma.PrismaClientKnownRequestError) {

            switch (error.code) {

                // 삭제 대상 데이터가 존재하지 않는 경우
                case "P2025":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 부서입니다.",
                        },
                        { status: 404 }
                    );

                // 외래 키(FK) 제약조건 위반
                case "P2003":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "해당 부서를 참조하는 데이터가 있어 삭제할 수 없습니다.",
                        },
                        { status: 409 }
                    );

                // 그 외 Prisma 오류
                default:
                    break;
            }
        }

        // 그 외 모든 오류 처리
        return NextResponse.json(
            {
                success: false,
                message: "부서 삭제 실패",
            },
            { status: 500 }
        );
    }
}