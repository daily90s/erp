import assert from "node:assert/strict";

import {
    prisma,
} from "../src/lib/database/prisma";

import {
    SCHEDULE_TYPES,
    SCHEDULE_COLORS,
} from "../src/features/schedules/types";

import {
    hasScheduleNotificationAccess,
    resolveScheduleNotificationRecipients,
    getScheduleNotificationAttendeeIds,
    getScheduleNotificationUserIds,
    createScheduleNotificationInTransaction,
} from "../src/features/schedules/notification-service";

import {
    NOTIFICATION_TYPES,
} from "../src/features/notifications/policy";

/**
 * 개발 DB에서 일정 알림 수신 권한 및 공통 알림 저장을 검증합니다.
 *
 * 임시 일정과 참석자 및 알림을 동일 트랜잭션에서 생성하지만
 * 마지막에 모두 롤백합니다. Redis 이벤트는 발행하지 않습니다.
 * 실제 화면 등록·수정·삭제 흐름은 별도 통합 테스트로 검증합니다.
 */
async function main(): Promise<void> {

    const users = await prisma.users.findMany({
        where: {
            is_active: true,
        },
        orderBy: {
            user_id: "asc",
        },
        select: {
            user_id: true,
            employee_id: true,
        },
    });

    // 일정 접근 권한이 있는 실제 계정을 테스트 대상으로 선택합니다.
    let recipient: typeof users[number] | undefined;

    for (const user of users) {
        if (await hasScheduleNotificationAccess(prisma, user.user_id)) {
            recipient = user;
            break;
        }
    }

    if (!recipient) {
        throw new Error("일정 조회 권한이 있는 활성 사용자가 없습니다.");
    }

    const testUser = recipient;
    const rollback = new Error("SCHEDULE_NOTIFICATION_TEST_ROLLBACK");

    const notificationIds: number[] = [];
    let scheduleId = 0;

    await assert.rejects(
        prisma.$transaction(async (tx) => {
            const now = new Date();

            const row = await tx.schedules.create({
                data: {
                    employee_id: testUser.employee_id,
                    schedule_type: SCHEDULE_TYPES.COMPANY,
                    schedule_title: "롤백 대상 즉시 알림 테스트",
                    start_dt: now,
                    end_dt: new Date(now.getTime() + 3_600_000),
                    is_all_day: false,
                    color_code: SCHEDULE_COLORS.BLUE,
                    create_user: testUser.employee_id,
                },
            });

            scheduleId = row.schedule_id;

            await tx.schedule_attendees.create({
                data: {
                    schedule_id: scheduleId,
                    employee_id: testUser.employee_id,
                    create_user: testUser.employee_id,
                },
            });

            const info = {
                ...row,
                schedule_type: SCHEDULE_TYPES.COMPANY,
                start_dt: row.start_dt.toISOString(),
                end_dt: row.end_dt.toISOString(),
            };

            const employeeIds = await getScheduleNotificationAttendeeIds(
                tx,
                scheduleId
            );

            assert.deepEqual(employeeIds, [testUser.employee_id]);

            // 실제 등록된 참석자만 사용자 ID로 변환
            const recipients = await resolveScheduleNotificationRecipients(
                tx,
                info,
                employeeIds
            );

            assert.deepEqual(
                getScheduleNotificationUserIds(
                    recipients,
                    employeeIds
                ),
                [testUser.user_id]
            );

            // 작성자 스스로에게 즉시 알림을 발송하지 않는 조건 확인
            const excluded = await resolveScheduleNotificationRecipients(
                tx,
                info,
                employeeIds,
                testUser.employee_id
            );

            assert.equal(excluded.size, 0);

            // 개인 일정에 다른 사원을 전달하더라도 수신 대상으로 선택하지 않음
            const personal = await resolveScheduleNotificationRecipients(
                tx,
                {
                    ...info,
                    schedule_type: SCHEDULE_TYPES.PERSONAL,
                    employee_id: 0,
                },
                employeeIds
            );

            assert.equal(personal.size, 0);

            assert.equal(
                await createScheduleNotificationInTransaction(
                    tx,
                    "INVITATION",
                    info,
                    "SINGLE",
                    [],
                    testUser.employee_id
                ),
                null
            );

            /**
             * 실제 공통 알림 저장 경로를 각각 검증합니다.
             *
             * 테스트용 수신자에게 직접 저장하지만 전체 롤백하므로
             * 작성자 테스트 계정에 실제 알림은 전달되지 않습니다.
             */
            const cases = [
                ["INVITATION", NOTIFICATION_TYPES.SCHEDULE_INVITATION],
                ["UPDATED", NOTIFICATION_TYPES.SCHEDULE_UPDATED],
                ["REMOVED", NOTIFICATION_TYPES.SCHEDULE_DELETED],
                ["DELETED", NOTIFICATION_TYPES.SCHEDULE_DELETED],
            ] as const;

            for (const [action, type] of cases) {
                const created = await createScheduleNotificationInTransaction(
                    tx,
                    action,
                    info,
                    "SINGLE",
                    [testUser.user_id],
                    testUser.employee_id
                );
                assert.ok(created);
                notificationIds.push(created.notificationId);

                const notification = await tx.notifications.findUniqueOrThrow({
                    where: {
                        notification_id: created.notificationId,
                    },
                });
                assert.equal(notification.notification_type, type);
                assert.equal(notification.source_type, "SCHEDULE");
                assert.equal(notification.source_id, scheduleId);
            }

            assert.equal(await tx.notification_recipients.count({
                where: {
                    notification_id: {
                        in: notificationIds,
                    },
                    user_id: testUser.user_id,
                },
            }), 4);

            throw rollback;
        }, {
            timeout: 30_000,
        }),
        (error: unknown) => error === rollback
    );

    // 일정, 원본 알림 및 수신자가 모두 롤백되었는지 확인합니다.
    assert.ok(scheduleId > 0);
    assert.equal(notificationIds.length, 4);

    assert.equal(await prisma.schedules.count({
        where: { schedule_id: scheduleId },
    }), 0);

    assert.equal(await prisma.notifications.count({
        where: { notification_id: { in: notificationIds } },
    }), 0);

    assert.equal(await prisma.notification_recipients.count({
        where: { notification_id: { in: notificationIds } },
    }), 0);

    console.log("[PASS] 등록된 참석자 및 현재 접근 권한 검증");
    console.log("[PASS] 작성자 자신 및 범위 외 수신자 제외");
    console.log("[PASS] 참석 요청·변경·참석 취소·삭제 알림 저장");
    console.log("[PASS] 일정, 알림 및 수신자 전체 롤백");
}

// 검증 실패 시 종료 코드를 설정하고 Prisma 연결을 정리합니다.
void main()
    .catch((error) => {
        console.error("일정 즉시 알림 서비스 테스트 실패:", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
