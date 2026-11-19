import { NextResponse } from "next/server";
import { getRoles } from "@/features/roles/service";

/**
 * 권한 목록 조회
 *
 * GET /api/roles
 */
export async function GET() {
    try {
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

import { createRole } from "@/features/roles/service";

/**
 * 권한 등록
 *
 * POST /api/roles
 */
export async function POST(request: Request) {
    try {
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