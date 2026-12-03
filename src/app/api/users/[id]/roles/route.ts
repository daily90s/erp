import { NextResponse } from "next/server";
import { assignUserRole } from "@/features/user-roles/service";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 사용자 권한 부여
 *
 * POST /api/users/{id}/roles
 *
 * - 로그인 인증 필요
 * - ADMIN 권한 필요
 */
export async function POST(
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
         * ADMIN 권한이 없는 사용자는 권한 부여 불가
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

        const { id } = await context.params;
        const userId = Number(id);
        const body = await request.json();

        /**
         * 권한 ID 입력값 정규화
         */
        const roleId =
            typeof body?.role_id === "number" ||
            typeof body?.role_id === "string"
                ? Number(body.role_id)
                : NaN;

        if (
            !Number.isInteger(userId) ||
            userId <= 0 ||
            !Number.isInteger(roleId) ||
            roleId <= 0
        ) {
            return NextResponse.json(
                { success: false, message: "올바르지 않은 사용자 또는 권한 ID입니다." },
                { status: 400 }
            );
        }

        const result = await assignUserRole(userId, roleId);

        return NextResponse.json(
            { success: true, data: result },
            { status: 201 }
        );
    } catch (error) {
        /**
         * Prisma 데이터베이스 제약조건 오류 처리
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error
        ) {
            if (error.code === "P2002") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "이미 부여된 권한입니다.",
                    },
                    { status: 409 }
                );
            }

            if (error.code === "P2003") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "사용자 또는 권한 정보가 변경되었습니다.",
                    },
                    { status: 409 }
                );
            }
        }

        /**
         * 사용자 권한 부여 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case "USER_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 사용자입니다.",
                        },
                        { status: 404 }
                    );

                case "ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "ROLE_INACTIVE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "비활성화된 권한은 부여할 수 없습니다.",
                        },
                        { status: 409 }
                    );

                case "ROLE_ALREADY_ASSIGNED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "이미 부여된 권한입니다.",
                        },
                        { status: 409 }
                    );
            }
        }

        /**
         * 기타 사용자 권한 부여 오류 처리
         */
        console.error("사용자 권한 부여 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "권한 부여에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}