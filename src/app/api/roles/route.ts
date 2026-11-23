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