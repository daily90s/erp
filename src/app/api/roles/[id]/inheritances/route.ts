import { NextResponse } from "next/server";
import {
    getRoleInheritances,
    saveRoleInheritances,
} from "@/features/roles/service";
import { requirePermission } from "@/lib/permissions/api-permission";
import { publishPermissionChangedEvent } from "@/lib/events/event-bus";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 권한 상속 목록 조회
 *
 * GET /api/roles/{id}/inheritances
 *
 * - 로그인 인증 필요
 * - 권한 조회 권한 필요
 * - 시스템 권한 상속 설정 제외
 */
async function handleGET(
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
        logger.error("권한 상속 목록 조회 실패", error, { module: "ROLES" });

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
 * - 상속 관계 변경의 영향을 받는 사용자 조회
 * - 트랜잭션 완료 이후 실시간 권한 변경 이벤트 발행
 * - 기존 API 응답 구조 유지
 */
async function handlePUT(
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
         *
         * 서비스 내부에서 다음 작업을
         * 하나의 트랜잭션으로 처리합니다.
         *
         * - 권한 변경 요청 직렬화
         * - 요청자 계정 및 유효 권한 재검증
         * - 최초 조회 목록과 현재 DB 목록 비교
         * - 신규 상속 대상 권한 검증
         * - 순환 상속 발생 여부 검사
         * - 변경된 상속 관계 추가 및 삭제
         * - 상속 관계 변경의 영향을 받는 사용자 조회
         *
         * 트랜잭션이 정상적으로 완료된 이후
         * 저장 결과 및 이벤트 발행 대상을 반환합니다.
         *
         * 구조 분해 할당을 사용하여
         * 실시간 이벤트 발행에 필요한 사용자 ID 목록과
         * 기존 클라이언트 응답 데이터를 분리합니다.
         */
        const {
            affectedUserIds,
            ...result
        } = await saveRoleInheritances(
            auth.user.userId,
            roleId,
            originalRoleIds,
            targetRoleIds
        );

        /**
         * 실시간 권한 변경 이벤트 발행
         *
         * 실제 상속 관계 추가 또는 해제가 발생하고
         * 영향받는 사용자가 존재하는 경우에만
         * Redis Pub/Sub 이벤트를 발행합니다.
         *
         * - 상속 관계가 변경된 역할의 사용자 포함
         * - 해당 역할을 상속받는 역할의 사용자 포함
         * - 다단계 역할 상속 관계 반영
         * - 대상 사용자에게만 SSE 이벤트 전송
         *
         * 상속 관계 변경사항이 없는 경우에는
         * 불필요한 실시간 이벤트를 발행하지 않습니다.
         *
         * DB 트랜잭션 완료 이후 이벤트를 발행하여
         * 롤백된 상속 관계 변경사항이 사용자에게
         * 전달되는 것을 방지합니다.
         *
         * Redis 이벤트 발행 실패는 공통 이벤트
         * 발행 함수 내부에서 처리하므로
         * 정상적으로 완료된 DB 저장 결과에는
         * 영향을 주지 않습니다.
         */
        if (
            (
                result.added_count > 0 ||
                result.removed_count > 0
            ) &&
            affectedUserIds.length > 0
        ) {
            await publishPermissionChangedEvent({
                scope: "USERS",
                userIds: affectedUserIds,
            });
        }

        /**
         * 권한 상속 설정 저장 결과 반환
         *
         * affectedUserIds는 실시간 이벤트 발행을 위한
         * 서버 내부 정보이므로 클라이언트 응답에서 제외합니다.
         *
         * 기존 클라이언트와의 호환성을 위해
         * 기존 저장 결과 구조를 그대로 유지합니다.
         *
         * - role_id
         * - added_count
         * - removed_count
         * - inherited_role_ids
         */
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
        logger.error("권한 상속 저장 실패", error, { module: "ROLES" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 상속 설정 저장에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/roles/[id]/inheritances",
    handleGET
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/roles/[id]/inheritances",
    handlePUT
);
