import { NextResponse } from "next/server";
import { updateUser } from "@/features/users/service";

/**
 * 사용자 수정 API
 *
 * PUT /api/users/{id}
 *
 * - 로그인 ID 수정
 * - 계정 활성화 / 비활성화
 * - 비밀번호 및 권한은 별도 관리
 */
export async function PUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const userId = Number(id);

        // 사용자 ID 검증
        if (!Number.isInteger(userId) || userId <= 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바른 사용자 ID가 아닙니다.",
                },
                { status: 400 }
            );
        }

        const body = await request.json();
        const { login_id, is_active } = body;

        // 입력값 검증
        if (
            typeof login_id !== "string" ||
            !login_id.trim() ||
            typeof is_active !== "boolean"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인 ID와 활성화 여부를 확인해 주세요.",
                },
                { status: 400 }
            );
        }

        const user = await updateUser(
            userId,
            login_id.trim(),
            is_active
        );

        return NextResponse.json({
            success: true,
            message: "사용자 정보가 수정되었습니다.",
            data: user,
        });
    } catch (error) {
        console.error("사용자 수정 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "사용자 수정 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}