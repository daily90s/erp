import { NextResponse } from "next/server";
import {
    getUsers,
    createUser,
} from "@/features/users/service";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { hasRole } from "@/lib/api-permission";

/**
 * 사용자 목록 조회 API
 *
 * GET /api/users
 *
 * - 사용자 계정 목록 조회
 * - 연결된 사원 정보 포함
 * - 사용자별 권한 정보 포함
 * - 비밀번호 해시는 반환하지 않음
 * - 로그인 인증된 사용자만 조회 가능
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

        const users = await getUsers();

        return NextResponse.json({
            success: true,
            data: users,
        });
    } catch (error) {
        console.error("사용자 목록 조회 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "사용자 목록 조회 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 사용자 등록 API
 *
 * POST /api/users
 *
 * - 사원 ID, 로그인 ID, 비밀번호 입력
 * - 필수값 검증
 * - 서비스 계층에서 비밀번호 해시 처리
 * - 로그인 인증 및 ADMIN 권한 필요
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
         * ADMIN 권한이 없는 사용자는 사용자 등록 불가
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

        const { employee_id, login_id, password } = body;

        // 필수값 검증
        if (
            !Number.isInteger(employee_id) ||
            employee_id <= 0 ||
            typeof login_id !== "string" ||
            !login_id.trim() ||
            typeof password !== "string" ||
            password.length < 8
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사원 ID, 로그인 ID, 8자 이상의 비밀번호를 확인해 주세요.",
                },
                { status: 400 }
            );
        }

        const createdUser = await createUser(
            employee_id,
            login_id.trim(),
            password
        );

        return NextResponse.json(
            {
                success: true,
                message: "사용자가 등록되었습니다.",
                data: createdUser,
            },
            { status: 201 }
        );
    } catch (error) {
        console.error("사용자 등록 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "사용자 등록 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}