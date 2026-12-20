import {
    NextResponse,
} from "next/server";

import {
    Prisma,
} from "@/generated/prisma/client";

import {
    requirePermission,
} from "@/lib/permissions/api-permission";

import {
    CommonCodeError,
} from "./validation";

import { logger } from "@/lib/logging/logger";

/**
 * 공통코드 API 성공 응답
 *
 * 사용자별 응답을 브라우저나 공유 캐시에 저장하지 않도록 제한합니다.
 */
export function codeResponse(
    data: unknown,
    status = 200
) {
    return NextResponse.json({
        success: true,
        data
    }, {
        status,
        headers: {
            "Cache-Control": "private, no-store"
        }
    });
}

/**
 * 공통코드 API 오류 응답 처리
 *
 * - 업무 검증 오류: 정의된 HTTP 상태 및 메시지 반환
 * - Prisma 제약조건 및 요청 충돌: HTTP 409
 * - 그 외 오류: 상세 내용은 서버 로그에만 출력
 */
export function codeError(
    error: unknown
) {
    const known = error instanceof CommonCodeError;
    // 중복, 외래키, 트랜잭션 충돌, 대상 레코드 부재 처리
    const conflict =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2003", "P2034", "P2025"].includes(error.code);
    if (!known && !conflict) {
        logger.error("공통코드 처리 실패", error, { module: "COMMON_CODES" });
    }
    return NextResponse.json({
        success: false,
        message: known
            ? error.message
            : conflict
                ? "코드가 중복되었거나 다른 요청과 충돌했습니다. 다시 조회해 주세요."
                : "공통코드를 처리하지 못했습니다.",
    }, {
        status: known ? error.status : conflict ? 409 : 500,
        headers: {
            "Cache-Control": "private, no-store"
        }
    });
}

/**
 * 관리자 API 권한 검사. 일반 업무의 공통코드 조회와 별도로 보호한다.
 */
export async function manageCodes(
    permission: string,
    operation: (actor: {
        userId: number;
        employeeId: number;
    }) => Promise<unknown>
) {
    try {
        // 로그인 및 요청별 상세 기능 권한 확인
        const auth = await requirePermission(permission);
        if (!auth.success) {
            return auth.response;
        }

        // 시스템 관리 영역 접근 권한 확인
        if (!auth.effectivePermissions.canAccessSystemManagement) {
            throw new CommonCodeError(
                403,
                "시스템 관리 권한이 필요합니다."
            );
        }

        // 검증된 사용자 정보로 업무 처리 실행 및 공통 응답 반환
        return codeResponse(await operation(auth.user) ?? null);
    } catch (error) {
        return codeError(error);
    }
}
