import { NextRequest, NextResponse } from "next/server";
import { verifyAccessToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getEffectivePermissions } from "@/features/permissions/service";

/**
 * 현재 로그인 사용자 조회
 *
 * GET /api/auth/current-user
 *
 * - JWT 인증
 * - 사용자 활성 상태 확인
 * - 사용자 기본 정보 및 권한 목록 반환
 */
export async function GET(request: NextRequest) {
    try {
        // HttpOnly 쿠키에서 JWT 조회
        const token = request.cookies.get("access_token")?.value;

        if (!token) {
            return NextResponse.json(


                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                { status: 401 }
            );
        }

        // JWT 서명 및 만료 시간 검증
        const payload = await verifyAccessToken(token);

        // JWT 검증 실패 시 인증 오류 반환
        if (!payload) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않거나 만료된 인증 정보입니다.",
                },
                { status: 401 }
            );
        }

        // DB에서 현재 사용자 상태 및 권한 목록 확인
        const user = await prisma.users.findUnique({
            where: {
                user_id: payload.userId,
            },
            select: {
                user_id: true,
                login_id: true,
                employee_id: true,
                is_active: true,
                employees: {
                    select: {
                        employee_name: true,
                    },
                },
            },
        });

        if (!user || !user.is_active) {
            return NextResponse.json(
                {
                    success: false,
                    message: "사용할 수 없는 계정입니다.",
                },
                { status: 401 }
            );
        }

        // 사용자의 유효 권한 조회
        // 직접 부여 및 상속 권한, 메뉴, 상세 기능 포함
        const effectivePermissions =
            await getEffectivePermissions(user.user_id);

        return NextResponse.json({
            success: true,
            data: {
                // 사용자 기본 정보
                userId: user.user_id,
                loginId: user.login_id,

                // 사용자와 연결된 사원 정보
                employeeId: user.employee_id,
                employeeName: user.employees.employee_name,

                // 직접 부여 및 상속을 통해 획득한 유효 권한 코드 목록
                roles: effectivePermissions.roles,

                // 접근 가능한 메뉴 코드 목록
                menus: effectivePermissions.menus,

                // 실행 가능한 상세 기능 권한 코드 목록
                permissions: effectivePermissions.permissions,

                // 사이드바 구성용 메뉴 계층 정보
                // 접근 가능한 메뉴 및 상위 메뉴의 계층 구조 반환
                sidebarMenus: effectivePermissions.sidebarMenus,
            },
        });
    } catch (error) {
        console.error("로그인 사용자 조회 오류:", error);

        return NextResponse.json(
            {
                success: false,
                message: "사용자 정보를 조회하지 못했습니다.",
            },
            { status: 500 }
        );
    }
}