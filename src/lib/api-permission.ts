import { prisma } from "@/lib/prisma";
import { getEffectivePermissions } from "@/features/permissions/service";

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
 * 사용자의 복수 상세 기능 권한 확인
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