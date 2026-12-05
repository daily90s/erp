import { NextResponse } from "next/server";
import {
    updateRole,
    deleteRole,
} from "@/features/roles/service";
import { requirePermission } from "@/lib/api-permission";

/**
 * 권한 수정
 *
 * PUT /api/roles/{id}
 *
 * - 로그인 인증 필요
 * - 권한 수정 권한 필요
 * - 등록된 권한 코드 변경 불가
 */
export async function PUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 권한 수정 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. ROLE_UPDATE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("ROLE_UPDATE");

        if (!auth.success) {
            return auth.response;
        }

        const { id } = await context.params;
        const roleId = Number(id);

        /**
         * 권한 ID 검증
         */
        if (!Number.isInteger(roleId) || roleId <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 권한 ID입니다.",
                },
                { status: 400 }
            );
        }

        const body = await request.json();

        /**
         * 권한 수정 입력값 정규화
         */
        const roleCode =
            typeof body?.role_code === "string"
                ? body.role_code.trim()
                : "";

        const roleName =
            typeof body?.role_name === "string"
                ? body.role_name.trim()
                : "";

        /**
         * 필수 입력값 검증
         */
        if (!roleCode || !roleName) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 코드와 권한명을 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 정보 수정
         *
         * 등록된 권한 코드 변경은 서비스에서 차단
         */
        const role = await updateRole(
            roleId,
            roleCode,
            roleName
        );

        return NextResponse.json({
            success: true,
            data: role,
        });
    } catch (error) {
        /**
         * Prisma 수정 대상 데이터 존재 여부 검사
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2025"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "존재하지 않는 권한입니다.",
                },
                { status: 404 }
            );
        }

        /**
         * 권한 수정 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case "ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "ROLE_CODE_IMMUTABLE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "등록된 권한 코드는 변경할 수 없습니다.",
                        },
                        { status: 400 }
                    );
            }
        }

        /**
         * 기타 권한 수정 오류 처리
         */
        console.error("권한 수정 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "권한 수정에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 권한 삭제 API
 *
 * DELETE /api/roles/{id}
 *
 * - 로그인 인증 필요
 * - 권한 삭제 권한 필요
 * - 시스템 권한 삭제 금지
 * - 사용 중인 권한 삭제 금지
 * - 다른 권한에서 상속 중인 권한 삭제 금지
 */
export async function DELETE(
    _request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 권한 삭제 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. ROLE_DELETE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("ROLE_DELETE");

        if (!auth.success) {
            return auth.response;
        }

        const { id } = await context.params;
        const roleId = Number(id);

        /**
         * 권한 ID 검증
         */
        if (!Number.isInteger(roleId) || roleId <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 권한 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 삭제
         *
         * - 시스템 권한 보호
         * - 사용자에게 부여된 권한 보호
         * - 다른 권한에서 상속 중인 권한 보호
         * - 서비스 내부 트랜잭션 처리
         */
        await deleteRole(roleId);

        return NextResponse.json({
            success: true,
            message: "권한이 삭제되었습니다.",
        });
    } catch (error) {
        /**
         * Prisma 데이터베이스 제약조건 오류 처리
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error
        ) {
            if (error.code === "P2025") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "존재하지 않는 권한입니다.",
                    },
                    { status: 404 }
                );
            }

            if (error.code === "P2003") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "다른 데이터에서 사용 중인 권한은 삭제할 수 없습니다.",
                    },
                    { status: 409 }
                );
            }
        }

        /**
         * 권한 삭제 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case "ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "SYSTEM_ROLE_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한은 삭제할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ROLE_IN_USE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "사용 중인 권한은 삭제할 수 없습니다.",
                        },
                        { status: 409 }
                    );

                case "ROLE_INHERITED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "다른 권한에서 상속 중인 권한은 삭제할 수 없습니다.",
                        },
                        { status: 409 }
                    );
            }
        }

        /**
         * 기타 권한 삭제 오류 처리
         */
        console.error("권한 삭제 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "권한 삭제 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}