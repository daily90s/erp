import { createNotification } from "../src/features/notifications/service";
import { NOTIFICATION_TYPES, isNotificationId } from "../src/features/notifications/policy";
import { prisma } from "../src/lib/database/prisma";

/**
 * 개발 DB에서 공통 알림 기능을 수동 검증하는 스크립트.
 * 실제 지정 계정에 알림 1건을 저장하고 기존 SSE로 발행한다.
 * 사번/사원 ID가 아닌 users.user_id를 전달해야 한다.
 *
 * npx tsx --env-file=.env scripts/test-notification-send.ts 2
 */
async function main() {
    const userId = Number(process.argv[2]);
    if (!isNotificationId(userId)) {
        throw new Error("대상 사용자 ID(users.user_id)를 지정해 주세요.");
    }

    const notificationId = await createNotification({
        notificationType: NOTIFICATION_TYPES.SYSTEM,
        title: "공통 알림 테스트",
        message: "알림센터 및 실시간 팝업을 확인해 주세요.",
        userIds: [userId],
        actorEmployeeId: null,
        targetPath: null,
    });

    console.log(`알림 등록 완료: notification_id=${notificationId}, user_id=${userId}`);
}

main()
    .catch(error => {
        console.error("알림 테스트 실패:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        // CLI에서만 사용한다. Next.js 서버 연결에는 영향을 주지 않는다.
        await prisma.$disconnect();
        // 기존 Redis API가 내보내는 클라이언트 종료 방식은 프로젝트에서 확인한다.
        // Pub/Sub 연결은 test script 프로세스 종료와 함께 정리된다.
        process.exit(process.exitCode ?? 0);
    });
