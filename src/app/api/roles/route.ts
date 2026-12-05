import { NextResponse } from "next/server";
import {
    getRoles,
    createRole,
} from "@/features/roles/service";
import { requirePermission } from "@/lib/api-permission";

/**
 * 권한 목록 조회
 *
 * GET /api/roles
 *
 * - 로그인 인증 필요
 * - 권한 목록 조회 권한 필요
 */
export async function GET() {
    try {
        /**
         * 공통 인증 및 권한 목록 조회 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. ROLE_READ 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("ROLE_READ");

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 권한 목록 조회
         */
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
 * - 권한 등록 권한 필요
 * - 시스템 권한 코드 사용 금지
 * - 기본 USER 권한 자동 상속
 */
export async function POST(request: Request) {
    try {
        /**
         * 공통 인증 및 권한 등록 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. ROLE_CREATE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission("ROLE_CREATE");

        if (!auth.success) {
            return auth.response;
        }

        const body = await request.json();

        const roleCode = body.role_code?.trim();
        const roleName = body.role_name?.trim();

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
         * 신규 권한 등록
         *
         * - 시스템 권한 코드 사용 방지
         * - 기본 USER 권한 자동 상속
         * - 서비스 내부 트랜잭션 처리
         */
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