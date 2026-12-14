import { NextResponse } from "next/server";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    getUnregisteredEmployeeReferences,
} from "@/features/employees/service";

/**
 * 사용자 계정 등록 가능 사원 목록 조회 API
 *
 * GET /api/users/employee-references
 *
 * - 사용자 관리 메뉴 접근 권한 필요
 * - SYS_USER_CREATE 상세 권한 필요
 * - 사용자 계정이 존재하지 않는 사원만 조회
 * - 개인정보 및 사용자 계정 정보 제외
 * - 사원 관리 메뉴의 활성 상태와 독립적으로 처리
 */
export async function GET() {

    try {

        // 사용자 등록 권한 검사
        const auth =
            await requirePermission("SYS_USER_CREATE");

        if (!auth.success) {
            return auth.response;
        }

        // 사용자 계정 미등록 사원 조회
        const employees =
            await getUnregisteredEmployeeReferences();

        return NextResponse.json(
            {
                success: true,
                data: employees,
            },
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );

    } catch (error) {

        console.error(
            "사용자 등록 가능 사원 조회 오류:",
            error
        );

        return NextResponse.json(
            {
                success: false,
                message: "사용자 등록 가능 사원 조회 실패",
            },
            { status: 500 }
        );
    }
}