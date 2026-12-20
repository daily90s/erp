/**
 * Next.js 서버 초기 실행
 *
 * - DB 메뉴 및 상세 권한 현황 조회
 * - 서버 시작 로그 출력
 * - 메뉴 및 권한 자동 등록 수행하지 않음
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== "nodejs") {
        return;
    }

    const { logger } = await import("@/lib/logging/logger");

    try {
        const { prisma } = await import("@/lib/database/prisma");

        const [
            totalMenuCount,
            activeMenuCount,
            totalPermissionCount,
            activePermissionCount,
        ] = await prisma.$transaction([
            prisma.menus.count(),

            prisma.menus.count({
                where: {
                    use_yn: "Y",
                },
            }),

            prisma.permissions.count(),

            prisma.permissions.count({
                where: {
                    use_yn: "Y",
                },
            }),
        ]);

        // 서버 시작 시 메뉴 및 권한 현황을 하나의 구조화 로그로 기록합니다.
        logger.info("메뉴 및 상세 권한 조회 완료", {
            module: "ERP",
            operation: "startup",
            totalMenuCount,
            activeMenuCount,
            inactiveMenuCount: totalMenuCount - activeMenuCount,
            totalPermissionCount,
            activePermissionCount,
            inactivePermissionCount: totalPermissionCount - activePermissionCount,
        });

    } catch (error) {
        logger.fatal("메뉴 및 권한 조회 실패", error, {
            module: "ERP",
            operation: "startup",
        });

        throw error;
    }
}
