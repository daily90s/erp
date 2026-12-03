import { NextResponse } from "next/server";
import { removeUserRole } from "@/features/user-roles/service";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 사용자 권한 해제
 *
 * DELETE /api/users/{id}/roles/{roleId}
 *
 * - 로그인 인증 필요
 * - ADMIN 권한 필요
 * - 기본 USER 권한 해제 금지
 * - 자신의 ADMIN 권한 해제 금지
 * - 마지막 활성 ADMIN 권한 해제 금지
 */
export async function DELETE(
    _request: Request,
    context: {
        params: Promise<{ id: string; roleId: string }>;
    }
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
         * ADMIN 권한이 없는 사용자는 권한 해제 불가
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

        const { id, roleId } = await context.params;
        const userId = Number(id);
        const targetRoleId = Number(roleId);

        if (
            !Number.isInteger(userId) ||
            userId <= 0 ||
            !Number.isInteger(targetRoleId) ||
            targetRoleId <= 0
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사용자 또는 권한 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 사용자 권한 해제
         *
         * 현재 로그인한 관리자 ID를 함께 전달하여
         * 자신의 ADMIN 권한 해제를 방지
         */
        await removeUserRole(
            userId,
            targetRoleId,
            user.userId
        );

        return NextResponse.json({
            success: true,
            message: "권한이 해제되었습니다.",
        });
    } catch (error) {
        /**
         * Prisma 삭제 대상 데이터 존재 여부 검사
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
                    message: "부여되지 않은 권한입니다.",
                },
                { status: 404 }
            );
        }

        /**
         * 사용자 권한 해제 서비스 검증 오류 처리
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

                case "USER_ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "부여되지 않은 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "DEFAULT_ROLE_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "기본 USER 권한은 해제할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "CANNOT_REMOVE_OWN_ADMIN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "자신의 관리자 권한은 해제할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "LAST_ADMIN_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "마지막 활성 관리자 권한은 해제할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ADMIN_ROLE_NOT_FOUND":
                    console.error("ADMIN 시스템 권한 설정 오류:", error);

                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한 설정에 문제가 있습니다.",
                        },
                        { status: 500 }
                    );
            }
        }

        /**
         * 기타 사용자 권한 해제 오류 처리
         */
        console.error("사용자 권한 해제 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "권한 해제에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}