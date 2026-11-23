import { prisma } from "@/lib/prisma";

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