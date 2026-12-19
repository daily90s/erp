import assert from "node:assert/strict";

import {
    prisma,
} from "../src/lib/database/prisma";

import {
    createNotificationInTransaction,
} from "../src/features/notifications/service";

import {
    NOTIFICATION_TYPES,
    NOTIFICATION_SOURCE_TYPES,
} from "../src/features/notifications/policy";

/**
 * 공통 알림의 외부 트랜잭션 연동 및 롤백을 검증합니다.
 *
 * 개발 DB의 활성 사용자 한 명을 대상으로 알림과 수신자를 등록한 뒤
 * 의도적으로 트랜잭션을 롤백합니다.
 * 실제 알림은 남지 않으며 Redis 이벤트도 발행하지 않습니다.
 *
 * AUTO_INCREMENT 번호는 사용될 수 있으므로 개발 DB에서 실행합니다.
 */
async function main(): Promise<void> {

    // 활성 사용자 계정 조회
    const user = await prisma.users.findFirst({
        where: {
            is_active: true,
        },
        orderBy: {
            user_id: "asc",
        },
        select: {
            user_id: true,
        },
    });

    if (!user) {
        throw new Error("테스트에 사용할 활성 사용자 계정이 없습니다.");
    }

    // 테스트용 롤백 신호와 실제 처리 오류를 구분합니다.
    const rollback = new Error("NOTIFICATION_TEST_ROLLBACK");

    const createdIds: number[] = [];

    await assert.rejects(
        prisma.$transaction(async (tx) => {

            /**
             * 기존 시스템 알림 호환성 검증
             *
             * 원본 업무가 없는 알림을 저장하고
             * 중복 수신자 ID가 제거되는지 확인합니다.
             */
            const system = await createNotificationInTransaction(
                tx,
                {
                    notificationType: NOTIFICATION_TYPES.SYSTEM,
                    title: "트랜잭션 테스트",
                    message: "롤백 대상 시스템 알림",
                    userIds: [
                        user.user_id,
                        user.user_id,
                    ],
                }
            );

            createdIds.push(system.notificationId);

            assert.deepEqual(
                system.userIds,
                [user.user_id]
            );

            const systemRow = await tx.notifications.findUnique({
                where: {
                    notification_id: system.notificationId,
                },
            });

            assert.ok(systemRow);
            assert.equal(systemRow.source_type, null);
            assert.equal(systemRow.source_id, null);

            /**
             * 일정 알림의 원본 업무 코드 저장 검증
             *
             * 공통 알림 계층은 원본 업무의 존재 여부가 아니라
             * 유형과 식별값의 형식 및 공통코드만 검증합니다.
             * 실제 일정 접근 권한과 존재 여부는 일정 서비스에서 처리합니다.
             */
            const schedule = await createNotificationInTransaction(
                tx,
                {
                    notificationType: NOTIFICATION_TYPES.SCHEDULE_REMINDER,
                    title: "트랜잭션 테스트",
                    message: "롤백 대상 일정 알림",
                    sourceType: NOTIFICATION_SOURCE_TYPES.SCHEDULE,
                    sourceId: 1,
                    userIds: [user.user_id],
                    targetPath: "/schedules",
                }
            );

            createdIds.push(schedule.notificationId);

            const scheduleRow = await tx.notifications.findUnique({
                where: {
                    notification_id: schedule.notificationId,
                },
            });

            assert.ok(scheduleRow);
            assert.equal(
                scheduleRow.source_type,
                NOTIFICATION_SOURCE_TYPES.SCHEDULE
            );
            assert.equal(scheduleRow.source_id, 1);

            // 트랜잭션 내부에서 두 알림의 수신자가 실제 저장되었는지 확인
            const recipients = await tx.notification_recipients.findMany({
                where: {
                    notification_id: {
                        in: createdIds,
                    },
                },
                orderBy: {
                    notification_id: "asc",
                },
                select: {
                    notification_id: true,
                    user_id: true,
                },
            });

            assert.deepEqual(
                recipients,
                createdIds.map((notificationId) => ({
                    notification_id: notificationId,
                    user_id: user.user_id,
                }))
            );

            // 강제로 전체 트랜잭션을 롤백합니다.
            throw rollback;
        }),
        (error: unknown) => error === rollback
    );

    console.log("[PASS] 시스템/일정 알림 트랜잭션 내부 저장");
    console.log("[PASS] 원본 업무 정보 및 수신자 중복 제거");

    // 트랜잭션 종료 후 알림 원본과 수신자가 모두 롤백되었는지 검증
    assert.equal(createdIds.length, 2);

    const [notifications, recipients] = await Promise.all([
        prisma.notifications.count({
            where: {
                notification_id: {
                    in: createdIds,
                },
            },
        }),
        prisma.notification_recipients.count({
            where: {
                notification_id: {
                    in: createdIds,
                },
            },
        }),
    ]);

    assert.equal(notifications, 0);
    assert.equal(recipients, 0);

    console.log("[PASS] 알림 원본 및 수신자 전체 롤백");
    console.log("공통 알림 트랜잭션 테스트 완료");
}

// 테스트 실패 시 종료 코드를 설정하고 Prisma 연결을 해제합니다.
void main()
    .catch((error) => {
        console.error("공통 알림 트랜잭션 테스트 실패:", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
