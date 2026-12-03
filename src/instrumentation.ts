/**
 * Next.js 서버 초기화 모듈
 *
 * 서버 인스턴스가 초기화될 때 실행됩니다.
 *
 * - Node.js Runtime에서만 실행
 * - 메뉴 및 상세 기능 권한 자동 동기화
 * - 초기화 결과 및 오류 로그 출력
 */
export async function register() {

    // Edge Runtime에서는 실행하지 않습니다.
    if (process.env.NEXT_RUNTIME !== "nodejs") {
        return;
    }

    try {

        console.info("[ERP] 서버 초기화 시작");

        /**
         * Prisma를 사용하는 모듈이므로
         * Node.js Runtime 확인 후 동적으로 가져옵니다.
         */
        const { syncPermissionRegistry } =
            await import("@/features/permissions/sync");

        // 메뉴 및 상세 기능 권한 동기화
        const result = await syncPermissionRegistry();

        console.info("[ERP] 메뉴 및 기능 권한 동기화 완료");

        console.info(
            `[ERP] 전체 메뉴: ${result.totalMenuCount}개`
        );

        console.info(
            `[ERP] 전체 기능 권한: ${result.totalPermissionCount}개`
        );

        console.info(
            `[ERP] 신규 메뉴: ${result.createdMenuCount}개`
        );

        console.info(
            `[ERP] 신규 기능 권한: ${result.createdPermissionCount}개`
        );

        console.info("[ERP] 서버 초기화 완료");

    } catch (error) {

        console.error("[ERP] 서버 초기화 실패", error);

        // 권한 초기화 실패 상태로 서버가
        // 정상 시작되는 것을 방지합니다.
        throw error;
    }
}