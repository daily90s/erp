import { NextResponse } from "next/server";
import {
    getRoles,
    createRole,
} from "@/features/roles/service";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 권한 목록 조회
 *
 * GET /api/roles
 *
 * - 로그인 인증 필요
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

        const roles = await getRoles();

        return NextResponse.json({
            success: true,
            data: roles,
        });
    } catch (error) {
        console.error("권한 목록 조회 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "권한 목록 조회에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 권한 등록
 *
 * POST /api/roles
 *
 * - 로그인 인증 필요
 * - ADMIN 권한 필요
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
         * ADMIN 권한이 없는 사용자는 권한 등록 불가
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

        const role = await createRole(roleCode, roleName);

        return NextResponse.json(
            {
                success: true,
                data: role,
            },
            { status: 201 }
        );
    } catch (error) {
        /**
         * 권한 코드 중복 검사
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2002"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "이미 사용 중인 권한 코드입니다.",
                },
                { status: 409 }
            );
        }

        /**
         * 권한 등록 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case "SYSTEM_ROLE_CODE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한 코드는 사용할 수 없습니다.",
                        },
                        { status: 400 }
                    );

                case "DEFAULT_ROLE_NOT_AVAILABLE":
                    console.error("기본 USER 권한 설정 오류:", error);

                    return NextResponse.json(
                        {
                            success: false,
                            message: "기본 권한 설정에 문제가 있습니다.",
                        },
                        { status: 500 }
                    );
            }
        }

        /**
         * 기타 권한 등록 오류 처리
         */
        console.error("권한 등록 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "권한 등록에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}