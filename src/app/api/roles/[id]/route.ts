import { NextResponse } from "next/server";
import {
    updateRole,
    deleteRole,
} from "@/features/roles/service";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 권한 수정
 *
 * PUT /api/roles/{id}
 *
 * - 로그인 인증 및 ADMIN 권한 필요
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
         * ADMIN 권한이 없는 사용자는 권한 수정 불가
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
        const roleId = Number(id);

        if (!Number.isInteger(roleId) || roleId <= 0) {
            return NextResponse.json(
                { success: false, message: "올바르지 않은 권한 ID입니다." },
                { status: 400 }
            );
        }

        const body = await request.json();
        const roleCode = body.role_code?.trim();
        const roleName = body.role_name?.trim();

        if (!roleCode || !roleName) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 코드와 권한명을 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        const role = await updateRole(roleId, roleCode, roleName);

        return NextResponse.json({
            success: true,
            data: role,
        });
    } catch (error) {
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
 * - 로그인 인증 및 ADMIN 권한 필요
 */
export async function DELETE(
    _request: Request,
    context: { params: Promise<{ id: string }> }
) {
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
     * ADMIN 권한이 없는 사용자는 권한 삭제 불가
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
    const roleId = Number(id);

    if (!Number.isInteger(roleId) || roleId <= 0) {
        return NextResponse.json(
            {
                success: false,
                message: "올바르지 않은 권한 ID입니다.",
            },
            { status: 400 }
        );
    }

    try {
        await deleteRole(roleId);

        return NextResponse.json({
            success: true,
            message: "권한이 삭제되었습니다.",
        });
    } catch (error) {
        if (error instanceof Error) {
            if (error.message === "ROLE_NOT_FOUND") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "존재하지 않는 권한입니다.",
                    },
                    { status: 404 }
                );
            }

            if (error.message === "ROLE_IN_USE") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "사용 중인 권한은 삭제할 수 없습니다.",
                    },
                    { status: 409 }
                );
            }
        }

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