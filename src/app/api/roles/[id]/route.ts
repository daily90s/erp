import { NextResponse } from "next/server";
import {
    getRoleById,
    updateRole,
    deleteRole,
} from "@/features/roles/service";
import { requirePermission } from "@/lib/permissions/api-permission";
import { publishPermissionChangedEvent } from "@/lib/events/event-bus";

import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 권한 상세 정보 조회
 *
 * GET /api/roles/{id}
 *
 * - 로그인 인증 필요
 * - 권한 조회 권한 필요
 * - 기본 USER 권한 조회 제외
 */
async function handleGET(
    request: Request,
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
         * 권한 상세 정보 조회
         */
        const role = await getRoleById(roleId);

        /**
         * 조회 대상 권한 존재 여부 확인
         */
        if (!role) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 정보를 찾을 수 없습니다.",
                },
                { status: 404 }
            );
        }

        return NextResponse.json({
            success: true,
            data: role,
        });
    } catch (error) {
        logger.error("권한 상세 조회 실패", error, { module: "ROLES" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 상세 조회에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 권한 수정
 *
 * PUT /api/roles/{id}
 *
 * - 로그인 인증 필요
 * - 권한 조회 권한 필요
 * - 실제 변경 항목별 상세 기능 권한 검사
 * - 시스템 권한 사용 상태 변경 금지
 * - 등록된 권한 코드 변경 불가
 * - 기본 USER 권한 수정 금지
 * - ADMIN 권한 수정 보호
 * - 사용 상태 변경 시 영향받는 사용자 조회
 * - 트랜잭션 완료 이후 실시간 권한 변경 이벤트 발행
 * - 기존 API 응답 구조 유지
 */
async function handlePUT(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {

        /**
         * 공통 인증 및 권한 조회 검사
         *
         * 실제 수정 항목에 따른 상세 기능 권한은
         * 서비스 내부에서 추가 검사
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
         * 요청 데이터 조회
         */
        const body = await request.json().catch(() => null);

        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 요청 데이터입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 수정 입력값 정규화
         */
        const roleCode =
            typeof body.role_code === "string"
                ? body.role_code.trim()
                : "";

        const roleName =
            typeof body.role_name === "string"
                ? body.role_name.trim()
                : "";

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
         * 권한 코드 및 권한명 길이 검증
         */
        if (roleCode.length > 50 || roleName.length > 100) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 코드는 50자, 권한명은 100자 이내로 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 설명 타입 검증
         */
        if (
            body.role_description !== undefined &&
            body.role_description !== null &&
            typeof body.role_description !== "string"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 권한 설명입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 설명 정규화
         *
         * 미전달: 기존 값 유지
         * 빈 문자열 또는 null: 설명 삭제
         */
        const roleDescription =
            body.role_description === undefined
                ? undefined
                : typeof body.role_description === "string"
                    ? body.role_description.trim() || null
                    : null;

        /**
         * 권한 설명 길이 검증
         */
        if (roleDescription && roleDescription.length > 500) {
            return NextResponse.json(
                {
                    success: false,
                    message: "권한 설명은 500자 이내로 입력해 주세요.",
                },
                { status: 400 }
            );
        }

        /**
         * 사용 상태 조회
         *
         * 미전달 시 기존 상태 유지
         */
        const useYn = body.use_yn;

        /**
         * 사용 상태 검증
         */
        if (
            useYn !== undefined &&
            useYn !== "Y" &&
            useYn !== "N"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "올바르지 않은 사용 상태입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 권한 정보 및 사용 상태 수정
         *
         * 서비스 내부에서 다음 작업을
         * 하나의 트랜잭션으로 처리합니다.
         *
         * - 권한 변경 요청 직렬화
         * - 요청자 계정 및 유효 권한 재검증
         * - 실제 변경 항목 확인
         * - 권한 정보 및 사용 상태 수정
         * - 사용 상태 변경의 영향을 받는 사용자 조회
         *
         * 트랜잭션이 정상적으로 완료된 이후
         * 수정된 권한 정보 및 이벤트 발행 대상을 반환합니다.
         */
        const {
            role,
            isStatusChanged,
            affectedUserIds,
        } = await updateRole(
            auth.user.userId,
            roleId,
            roleCode,
            roleName,
            roleDescription,
            useYn
        );

        /**
         * 실시간 권한 변경 이벤트 발행
         *
         * 실제 권한 사용 상태가 변경되고
         * 영향받는 사용자가 존재하는 경우에만
         * Redis Pub/Sub 이벤트를 발행합니다.
         *
         * - 권한 활성화 및 비활성화 반영
         * - 해당 역할을 직접 부여받은 사용자 포함
         * - 다단계 역할 상속 관계에 따른 사용자 포함
         * - 대상 사용자에게만 SSE 이벤트 전송
         *
         * 권한명 또는 설명만 변경된 경우에는
         * 사용자 유효 권한에 영향을 주지 않으므로
         * 이벤트를 발행하지 않습니다.
         *
         * DB 트랜잭션 완료 이후 이벤트를 발행하여
         * 롤백된 변경사항이 사용자에게 전달되는 것을
         * 방지합니다.
         *
         * Redis 이벤트 발행 실패는 공통 이벤트
         * 발행 함수 내부에서 처리하므로
         * 정상적으로 완료된 DB 수정 결과에는
         * 영향을 주지 않습니다.
         */
        if (
            isStatusChanged &&
            affectedUserIds.length > 0
        ) {
            await publishPermissionChangedEvent({
                scope: "USERS",
                userIds: affectedUserIds,
            });
        }

        /**
         * 권한 수정 결과 반환
         *
         * 실시간 이벤트 발행에 사용되는 내부 정보는
         * 클라이언트 응답에 포함하지 않습니다.
         *
         * 기존 클라이언트와의 호환성을 위해
         * 수정된 권한 정보만 data에 반환합니다.
         */
        return NextResponse.json({
            success: true,
            data: role,
        });
    } catch (error) {

        /**
         * Prisma 수정 대상 데이터 존재 여부 검사
         */
        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2025"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "존재하지 않는 권한입니다.",
                },
                { status: 404 }
            );
        }

        /**
         * 권한 수정 서비스 검증 오류 처리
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

                case "ROLE_NOT_FOUND":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "존재하지 않는 권한입니다.",
                        },
                        { status: 404 }
                    );

                case "ROLE_CODE_IMMUTABLE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "등록된 권한 코드는 변경할 수 없습니다.",
                        },
                        { status: 400 }
                    );

                case "DEFAULT_ROLE_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "기본 USER 권한은 수정할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ADMIN_PERMISSION_REQUIRED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "ADMIN 권한은 ADMIN 권한 보유자만 수정할 수 있습니다.",
                        },
                        { status: 403 }
                    );
                case "ROLE_UPDATE_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "권한 정보 수정 권한이 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ROLE_STATUS_UPDATE_FORBIDDEN":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "권한 상태 변경 권한이 없습니다.",
                        },
                        { status: 403 }
                    );

                case "SYSTEM_ROLE_STATUS_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한의 사용 상태는 변경할 수 없습니다.",
                        },
                        { status: 403 }
                    );
            }
        }

        /**
         * 기타 권한 수정 오류 처리
         */
        logger.error("권한 수정 실패", error, { module: "ROLES" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 수정에 실패했습니다.",
            },
            { status: 500 }
        );
    }
}

/**
 * 권한 삭제 API
 *
 * DELETE /api/roles/{id}
 *
 * - 로그인 인증 필요
 * - 권한 조회 및 삭제 권한 필요
 * - 시스템 권한 삭제 금지
 * - 사용 중인 권한 삭제 금지
 * - 다른 권한에서 상속 중인 권한 삭제 금지
 */
async function handleDELETE(
    _request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        /**
         * 공통 인증 및 권한 삭제 검사
         *
         * 1. JWT 및 DB 사용자 활성 상태 검증
         * 2. SYS_PERMISSION_BUSINESS_DELETE 권한 확인
         * 3. 인증 실패 시 HTTP 401 반환
         * 4. 권한 부족 시 HTTP 403 반환
         */
        const auth = await requirePermission(
            "SYS_PERMISSION_BUSINESS_DELETE"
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
         * 권한 삭제
         *
         * - 시스템 권한 보호
         * - 사용자에게 부여된 권한 보호
         * - 다른 권한에서 상속 중인 권한 보호
         * - 서비스 내부 트랜잭션 처리
         */
        await deleteRole(
            auth.user.userId,
            roleId
        );

        return NextResponse.json({
            success: true,
            message: "권한이 삭제되었습니다.",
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
            if (error.code === "P2025") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "존재하지 않는 권한입니다.",
                    },
                    { status: 404 }
                );
            }

            if (error.code === "P2003") {
                return NextResponse.json(
                    {
                        success: false,
                        message: "다른 데이터에서 사용 중인 권한은 삭제할 수 없습니다.",
                    },
                    { status: 409 }
                );
            }
        }

        /**
         * 권한 삭제 서비스 검증 오류 처리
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
                            message: "권한 삭제 권한이 없습니다.",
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

                case "SYSTEM_ROLE_PROTECTED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "시스템 권한은 삭제할 수 없습니다.",
                        },
                        { status: 403 }
                    );

                case "ROLE_IN_USE":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "사용 중인 권한은 삭제할 수 없습니다.",
                        },
                        { status: 409 }
                    );

                case "ROLE_INHERITED":
                    return NextResponse.json(
                        {
                            success: false,
                            message: "다른 권한에서 상속 중인 권한은 삭제할 수 없습니다.",
                        },
                        { status: 409 }
                    );
            }
        }

        /**
         * 기타 권한 삭제 오류 처리
         */
        logger.error("권한 삭제 실패", error, { module: "ROLES" });

        return NextResponse.json(
            {
                success: false,
                message: "권한 삭제 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/roles/[id]",
    handleGET
);

export const PUT = withRequestLogging(
    "PUT",
    "/api/roles/[id]",
    handlePUT
);

export const DELETE = withRequestLogging(
    "DELETE",
    "/api/roles/[id]",
    handleDELETE
);
