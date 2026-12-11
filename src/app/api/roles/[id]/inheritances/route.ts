import { NextResponse } from "next/server";
import {
    getRoleInheritances,
    saveRoleInheritances,
} from "@/features/roles/service";
import { requirePermission } from "@/lib/api-permission";

/**
 * 권한 상속 목록 조회
 *
 * GET /api/roles/{id}/inheritances
 *
 * - 로그인 인증 필요
 * - 권한 조회 권한 필요
 * - 시스템 권한 상속 설정 제외
 */
export async function GET(
    _request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 권한 조회 검사
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_BUSINESS_READ"
        );

        if (!auth.success) {
            return auth.response;
        }

        const { id } = await context.params;
        const roleId = Number(id);

        /**
         * 권한 ID 검증
         */
        if (
            !Number.isSafeInteger(roleId) ||
            roleId <= 0 ||
            roleId > 2147483647
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 권한 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 동일한 트랜잭션에서 권한 상속 목록 통합 조회
         */
        const result = await getRoleInheritances(roleId);

        /**
         * 권한 상속 목록 반환
         */
        return NextResponse.json({
            success: true,
            data: result,
        });
    } catch (error) {

        /**
         * 권한 상속 조회 검증 오류 처리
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

                case "SYSTEM_ROLE_INHERITANCE_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한은 상속을 설정할 수 없습니다.",
                        },
                        { status: 403 }
                    );
            }
        }

        /**
         * 기타 권한 상속 조회 오류 처리
         */
        console.error("권한 상속 목록 조회 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "권한 상속 목록 조회에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 권한 상속 관계 일괄 저장
 *
 * PUT /api/roles/{id}/inheritances
 *
 * - 로그인 인증 필요
 * - 권한 조회 권한 필요
 * - 권한 상속 설정 권한 필요
 * - 시스템 권한 보호
 * - 상속 관계 추가 및 해제 일괄 처리
 */
export async function PUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 상속 설정 권한 검사
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_BUSINESS_UPDATE_INHERITANCE"
        );

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 권한 조회 권한 추가 검사
         */
        if (
            !auth.effectivePermissions.permissions.includes(
                "SYS_PERMISSION_BUSINESS_READ"
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 조회 권한이 없습니다.",
                },
                { status: 403 }
            );
        }

        const { id } = await context.params;
        const roleId = Number(id);

        /**
         * 권한 ID 검증
         */
        if (
            !Number.isSafeInteger(roleId) ||
            roleId <= 0 ||
            roleId > 2147483647
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 권한 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 요청 데이터 조회
         */
        const body = await request.json().catch(() => null);

        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 요청 데이터입니다.",
                },
                { status: 400 }
            );
        }

        const originalRoleIds = body.original_role_ids;
        const targetRoleIds = body.target_role_ids;

        /**
         * 권한 ID 배열 검증
         */
        const isValidRoleIds = (
            value: unknown
        ): value is number[] =>
            Array.isArray(value) &&
            value.every(
                (id) =>
                    typeof id === "number" &&
                    Number.isSafeInteger(id) &&
                    id > 0 &&
                    id <= 2147483647
            ) &&
            new Set(value).size === value.length;

        if (
            !isValidRoleIds(originalRoleIds) ||
            !isValidRoleIds(targetRoleIds)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 권한 ID 목록입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 상속 관계 일괄 저장
         */
        const result = await saveRoleInheritances(
            auth.user.userId,
            roleId,
            originalRoleIds,
            targetRoleIds
        );

        return NextResponse.json({
            success: true,
            message: "권한 상속 설정이 저장되었습니다.",
            data: result,
        });

    } catch (error) {

        /**
         * Prisma 데이터베이스 제약조건 오류 처리
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error
        ) {
            if (
                error.code === "P2002" ||
                error.code === "P2003" ||
                error.code === "P2025"
            ) {
                return NextResponse.json(
                    {
                        success: false,
                        message:
                            "권한 정보가 변경되었습니다. 다시 조회한 후 저장해 주세요.",
                    },
                    { status: 409 }
                );
            }
        }

        /**
         * 권한 상속 저장 서비스 검증 오류 처리
         */
        if (error instanceof Error) {
            switch (error.message) {
                case "REQUESTER_INACTIVE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "로그인이 필요합니다.",
                        },
                        { status: 401 }
                    );

                case "ROLE_READ_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "권한 조회 권한이 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ROLE_ACTION_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "권한 상속 설정 권한이 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "INVALID_ROLE_IDS":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "올바르지 않은 권한 ID 목록입니다.",
                        },
                        { status: 400 }
                    );

                case "SYSTEM_ROLE_INHERITANCE_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한의 상속 관계는 변경할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "SELF_INHERITANCE_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "자기 자신을 상속받을 수 없습니다.",
                        },
                        { status: 400 }
                    );

                case "CIRCULAR_INHERITANCE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "순환 상속이 발생하는 권한은 상속받을 수 없습니다.",
                        },
                        { status: 409 }
                    );

                case "ROLE_INACTIVE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "비활성 권한은 새롭게 상속받을 수 없습니다.",
                        },
                        { status: 409 }
                    );

                case "ROLE_INHERITANCES_CHANGED":
                    return NextResponse.json(
                        {
                            success: false,
                            message:
                                "상속 관계가 변경되었습니다. 다시 조회한 후 저장해 주세요.",
                        },
                        { status: 409 }
                    );
            }
        }

        /**
         * 기타 권한 상속 저장 오류 처리
         */
        console.error("권한 상속 저장 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "권한 상속 설정 저장에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}