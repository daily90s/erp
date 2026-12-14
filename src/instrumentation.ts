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

        console.log(
            "========================================"
        );
        console.log("[ERP] 메뉴 및 상세 권한 조회 완료");
        console.log(
            `[ERP] 전체 메뉴: ${totalMenuCount}건`
        );
        console.log(
            `[ERP] 활성 메뉴: ${activeMenuCount}건`
        );
        console.log(
            `[ERP] 비활성 메뉴: ${
                totalMenuCount - activeMenuCount
            }건`
        );
        console.log(
            `[ERP] 전체 상세 권한: ${totalPermissionCount}건`
        );
        console.log(
            `[ERP] 활성 상세 권한: ${activePermissionCount}건`
        );
        console.log(
            `[ERP] 비활성 상세 권한: ${
                totalPermissionCount - activePermissionCount
            }건`
        );
        console.log(
            "========================================"
        );

    } catch (error) {
        console.error(
            "[ERP] 메뉴 및 권한 조회 실패:",
            error
        );

        throw error;
    }
}