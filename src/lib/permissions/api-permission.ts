import { NextResponse } from "next/server";
import { prisma } from "@/lib/database/prisma";
import { getAuthenticatedUser } from "@/lib/auth/api-auth";
import { getEffectivePermissions } from "@/features/permissions/effective/service";
import { authCacheReader } from "@/features/auth/cache-read";
import type { EffectivePermissions } from "@/features/permissions/effective/service";

/**
 * API 공통 사용자 권한 검사
 *
 * 1. 인증된 사용자 ID 전달받기
 * 2. 사용자에게 부여된 권한 조회
 * 3. 요청한 권한 코드 보유 여부 확인
 *
 * @param userId - 인증된 사용자 ID
 * @param roleCode - 확인할 권한 코드
 * @returns 권한 보유 여부
 */
export async function hasRole(
    userId: number,
    roleCode: string
): Promise<boolean> {

    // 사용자에게 해당 권한이 부여되어 있는지 확인
    const userRole = await prisma.user_roles.findFirst({
        where: {
            user_id: userId,
            roles: {
                role_code: roleCode,
            },
        },
        select: {
            role_id: true,
        },
    });

    return userRole !== null;
}

/**
 * 사용자의 메뉴 접근 권한 확인
 *
 * - 직접 부여 및 상속 권한 포함
 * - 메뉴 및 상위 메뉴 사용 여부 반영
 *
 * @param userId - 인증된 사용자 ID
 * @param menuCode - 확인할 메뉴 코드
 * @returns 메뉴 접근 가능 여부
 */
export async function hasMenu(
    userId: number,
    menuCode: string
): Promise<boolean> {

    const effectivePermissions =
        await getEffectivePermissions(userId);

    return effectivePermissions.menus.includes(menuCode);
}

/**
 * 사용자의 상세 기능 권한 확인
 *
 * - 직접 부여 및 상속 권한 포함
 * - 해당 메뉴 접근 권한 포함
 * - 상세 기능 사용 여부 반영
 *
 * @param userId - 인증된 사용자 ID
 * @param permissionCode - 확인할 상세 기능 권한 코드
 * @returns 상세 기능 실행 가능 여부
 */
export async function hasPermission(
    userId: number,
    permissionCode: string
): Promise<boolean> {

    const effectivePermissions =
        await getEffectivePermissions(userId);

    return effectivePermissions.permissions.includes(
        permissionCode
    );
}

/**
 * 사용자의 복수 상세 기능 권한 확인 (AND)
 *
 * - 권한 정보를 한 번만 조회
 * - 요청한 모든 상세 기능 권한을 보유해야 허용
 *
 * @param userId - 인증된 사용자 ID
 * @param permissionCodes - 확인할 상세 기능 권한 코드 목록
 * @returns 모든 상세 기능 권한 보유 여부
 */
export async function hasPermissions(
    userId: number,
    permissionCodes: string[]
): Promise<boolean> {

    // 검사 대상이 없는 경우 접근 거부
    if (permissionCodes.length === 0) {
        return false;
    }

    const effectivePermissions =
        await getEffectivePermissions(userId);

    const permissionSet = new Set(
        effectivePermissions.permissions
    );

    return permissionCodes.every(
        (permissionCode) =>
            permissionSet.has(permissionCode)
    );
}

/**
 * API 접근 권한 검사 결과 타입
 *
 * - 인증 및 권한 검사 성공 시 사용자 정보와 유효 권한 반환
 * - 검사 실패 시 HTTP 오류 응답 반환
 */
export type PermissionCheckResult =
    | {
    success: true;
    user: NonNullable<
        Awaited<ReturnType<typeof getAuthenticatedUser>>
    >;
    effectivePermissions: EffectivePermissions;
}
    | {
    success: false;
    response: NextResponse;
};

/**
 * API 공통 인증 및 단일 상세 기능 권한 검사
 *
 * - 공통 복수 권한 검사 함수 재사용
 * - 기존 단일 권한 검사 방식 유지
 *
 * @param permissionCode - 필요한 상세 기능 권한 코드
 * @returns 인증 및 권한 검사 결과
 */
export async function requirePermission(
    permissionCode: string
): Promise<PermissionCheckResult> {

    return requireAnyPermission([permissionCode]);
}

/**
 * API 공통 인증 및 복수 상세 기능 권한 검사 (OR)
 *
 * 1. JWT 및 사용자 활성 상태 확인
 * 2. 사용자 유효 권한 조회
 * 3. 요청한 상세 기능 권한 중 하나 이상 보유 여부 확인
 * 4. 인증된 사용자 정보 및 유효 권한 반환
 *
 * 상세 기능 권한 산출 시 메뉴 접근 권한도 함께
 * 반영되므로 별도의 메뉴 권한 검사는 수행하지 않습니다.
 *
 * 검사 대상 권한이 없는 경우 접근을 거부합니다.
 *
 * @param permissionCodes - 허용할 상세 기능 권한 코드 목록
 * @returns 인증 및 권한 검사 결과
 */
export async function requireAnyPermission(
    permissionCodes: string[]
): Promise<PermissionCheckResult> {

    // 1. 로그인 인증 및 계정 활성 상태 확인
    const user = await getAuthenticatedUser();

    if (!user) {
        return {
            success: false,
            response: NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                }
            ),
        };
    }

    // 2. DB 버전이 검증된 유효 권한 조회 (캐시 장애 시 DB 직접 조회)
    const effectivePermissions =
        await authCacheReader.getPermissions(user.userId);

    // 3. 유효 상세 권한을 Set으로 변환
    const permissionSet = new Set(
        effectivePermissions.permissions
    );

    // 4. 요청한 권한 중 하나 이상 보유 여부 확인
    const hasRequiredPermission = permissionCodes.some(
        (permissionCode) =>
            permissionSet.has(permissionCode)
    );

    // 권한 미보유 또는 검사 대상이 없는 경우 접근 거부
    if (!hasRequiredPermission) {
        return {
            success: false,
            response: NextResponse.json(
                {
                    success: false,
                    message: "접근 권한이 없습니다.",
                },
                {
                    status: 403,
                }
            ),
        };
    }

    // 5. 인증 및 권한 검사 성공
    return {
        success: true,
        user,
        effectivePermissions,
    };
}

/**
 * API 공통 인증 및 기본 조회 권한 검사
 *
 * 1. JWT 및 사용자 활성 상태 확인
 * 2. 사용자 유효 권한 조회
 * 3. 기본 조회 권한 보유 여부 확인
 * 4. 인증된 사용자 정보 및 유효 권한 반환
 *
 * - GENERAL 등급의 조회 권한만 허용
 * - 메뉴 접근 권한 보유 여부와 독립적으로 검사
 * - 비활성 메뉴 및 상세 기능 권한 제외
 * - 개인정보 및 업무 제한 조회 권한 제외
 *
 * @param permissionCode - 필요한 기본 조회 권한 코드
 * @returns 인증 및 권한 검사 결과
 */
export async function requireBasicReadPermission(
    permissionCode: string
): Promise<PermissionCheckResult> {

    // 1. 로그인 인증 및 계정 활성 상태 확인
    const user = await getAuthenticatedUser();

    if (!user) {
        return {
            success: false,
            response: NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                }
            ),
        };
    }

    // 2. DB 버전이 검증된 유효 권한 조회 (캐시 장애 시 DB 직접 조회)
    const effectivePermissions =
        await authCacheReader.getPermissions(user.userId);

    // 3. 기본 조회 권한 보유 여부 확인
    const hasRequiredPermission =
        effectivePermissions.basicReadPermissions.includes(
            permissionCode
        );

    // 4. 기본 조회 권한 미보유 시 접근 거부
    if (!hasRequiredPermission) {
        return {
            success: false,
            response: NextResponse.json(
                {
                    success: false,
                    message: "조회 권한이 없습니다.",
                },
                {
                    status: 403,
                }
            ),
        };
    }

    // 5. 인증 및 권한 검사 성공
    return {
        success: true,
        user,
        effectivePermissions,
    };
}

/**
 * ADMIN 전용 API 공통 인증 및 권한 검사
 *
 * - JWT 및 사용자 활성 상태 확인
 * - 직접 부여된 활성 ADMIN 시스템 권한 확인
 * - 상세 기능 권한 부여 여부와 관계없이 검사
 * - 일반 업무 권한을 통한 접근 불가
 *
 * @returns 인증 및 관리자 권한 검사 결과
 */
export async function requireAdmin(): Promise<PermissionCheckResult> {

    // 1. 로그인 인증 및 계정 활성 상태 확인
    const user = await getAuthenticatedUser();

    if (!user) {
        return {
            success: false,
            response: NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                }
            ),
        };
    }

    // 2. DB 버전이 검증된 유효 권한 조회 (캐시 장애 시 DB 직접 조회)
    const effectivePermissions =
        await authCacheReader.getPermissions(user.userId);

    // 3. ADMIN 시스템 권한 확인
    if (!effectivePermissions.roles.includes("ADMIN")) {
        return {
            success: false,
            response: NextResponse.json(
                {
                    success: false,
                    message: "관리자만 접근할 수 있습니다.",
                },
                {
                    status: 403,
                }
            ),
        };
    }

    // 4. 인증 및 관리자 권한 검사 성공
    return {
        success: true,
        user,
        effectivePermissions,
    };
}

/** 시스템 관리 영역 접근 권한 검증 */
export async function requireSystemManagement(): Promise<PermissionCheckResult> {

    // 1. 로그인 인증 및 계정 활성 상태 확인
    const user = await getAuthenticatedUser();

    if (!user) {
        return {
            success: false,
            response: NextResponse.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                }
            ),
        };
    }

    // 2. DB 버전이 검증된 유효 권한 조회 (캐시 장애 시 DB 직접 조회)
    const effectivePermissions =
        await authCacheReader.getPermissions(user.userId);

    // 3. ADMIN 시스템 권한 확인
    if (!effectivePermissions.canAccessSystemManagement) {
        return {
            success: false,
            response: NextResponse.json(
                {
                    success: false,
                    message: "시스템 관리 권한이 필요합니다.",
                },
                {
                    status: 403,
                }
            ),
        };
    }

    // 4. 인증 및 관리자 권한 검사 성공
    return {
        success: true,
        user,
        effectivePermissions,
    };
}
