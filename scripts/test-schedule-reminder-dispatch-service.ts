import assert from "node:assert/strict";

import {
    prisma,
} from "../src/lib/database/prisma";

import {
    lockAdminRole,
} from "../src/lib/database/db-lock";

import {
    NOTIFICATION_JOB_STATUSES,
} from "../src/features/notification-jobs/policy";

import {
    claimNotificationJobInTransaction,
} from "../src/features/notification-jobs/service";

import {
    hasScheduleNotificationAccess,
} from "../src/features/schedules/notification-service";

import {
    createScheduleRecurrence,
} from "../src/features/schedules/recurrence-service";

import {
    saveScheduleReminderInTransaction,
    syncScheduleReminderJobsInTransaction,
} from "../src/features/schedules/reminder-service";

import {
    dispatchScheduleReminderInTransaction,
} from "../src/features/schedules/reminder-dispatch-service";

import type {
    ScheduleRecurrence,
} from "../src/features/schedules/types";

/**
 * 개발 DB 예약 발송 업무 검증
 *
 * 알림 시작 시각이 임박한 임시 일정을 만들고 현재 사용 가능한 계정
 * 한 명을 수신 대상으로 검증합니다.
 * 생성 일정, 반복 규칙, 예약 작업과 알림은 마지막에 전체 롤백합니다.
 * Redis 이벤트 및 스케줄러를 실제로 실행하지 않습니다.
 */
async function main(): Promise<void> {

    const users = await prisma.users.findMany({
        where: { is_active: true },
        orderBy: { user_id: "asc" },
        select: {
            user_id: true,
            employee_id: true,
        },
    });

    let user: typeof users[number] | undefined;

    for (const candidate of users) {
        if (await hasScheduleNotificationAccess(prisma, candidate.user_id)) {
            user = candidate;
            break;
        }
    }

    if (!user) {
        throw new Error("일정 조회 권한이 있는 활성 계정이 없습니다.");
    }

    const actor = user;
    const rollback = new Error("SCHEDULE_REMINDER_DISPATCH_TEST_ROLLBACK");

    const scheduleIds: number[] = [];
    const notificationIds: number[] = [];

    await assert.rejects(
        prisma.$transaction(async (tx) => {
            // 운영 경로와 동일한 잠금 순서로 테스트 준비를 진행합니다.
            await lockAdminRole(tx);

            const now = new Date(Math.floor(Date.now() / 1000) * 1000);
            const start = new Date(now.getTime() + 2 * 60_000);

            const daily: ScheduleRecurrence = {
                frequency: "DAILY",
                repeat_interval: 1,
                repeat_weekdays: null,
                end_type: "COUNT",
                repeat_until: null,
                repeat_count: 3,
            };

            for (const recurrence of [null, daily]) {
                const row = await tx.schedules.create({
                    data: {
                        employee_id: actor.employee_id,
                        schedule_type: "PERSONAL",
                        schedule_title: "롤백 대상 예약 발송 테스트",
                        start_dt: start,
                        end_dt: new Date(start.getTime() + 3_600_000),
                        is_all_day: false,
                        color_code: "BLUE",
                        create_user: actor.employee_id,
                    },
                });

                scheduleIds.push(row.schedule_id);

                if (recurrence) {
                    await createScheduleRecurrence(
                        tx,
                        row.schedule_id,
                        recurrence,
                        row.start_dt,
                        actor.employee_id
                    );
                }

                await saveScheduleReminderInTransaction(
                    tx,
                    row.schedule_id,
                    5,
                    actor.employee_id
                );

                await syncScheduleReminderJobsInTransaction(
                    tx,
                    {
                        schedule_id: row.schedule_id,
                        start_dt: row.start_dt.toISOString(),
                    },
                    recurrence,
                    5,
                    actor.employee_id,
                    false,
                    now
                );

                const job = await tx.notification_jobs.findFirstOrThrow({
                    where: {
                        source_type: "SCHEDULE",
                        source_id: row.schedule_id,
                        job_key: "SINGLE",
                    },
                });

                const claim = await claimNotificationJobInTransaction(
                    tx,
                    job.notification_job_id,
                    now
                );

                assert.ok(claim);

                if (recurrence) {
                    /**
                     * 테스트를 위해 원본 회차만 취소합니다.
                     *
                     * 업무 서비스는 보통 예약 작업까지 취소하지만,
                     * 취소 누락에도 실행기가 원본을 재검증하는지 확인하기 위해
                     * 여기서는 작업 상태를 의도적으로 유지합니다.
                     */
                    await tx.schedule_recurrence_exceptions.create({
                        data: {
                            schedule_id: row.schedule_id,
                            original_start_dt: row.start_dt,
                            exception_type: "CANCELLED",
                            create_user: actor.employee_id,
                        },
                    });
                }

                const result = await dispatchScheduleReminderInTransaction(
                    tx,
                    claim
                );

                const updated = await tx.notification_jobs.findUniqueOrThrow({
                    where: {
                        notification_job_id: job.notification_job_id,
                    },
                });

                if (recurrence) {
                    assert.equal(result.status, "CANCELLED");
                    assert.equal(updated.job_status, NOTIFICATION_JOB_STATUSES.CANCELLED);
                    assert.equal(updated.notification_id, null);

                } else {
                    assert.equal(result.status, "SENT");

                    if (result.status !== "SENT") {
                        throw new Error("예약 알림이 생성되지 않았습니다.");
                    }

                    notificationIds.push(result.notification.notificationId);

                    // 개인 일정 작성자 자신의 예약 알림은 정상 발송 대상입니다.
                    assert.deepEqual(
                        result.notification.userIds,
                        [actor.user_id]
                    );

                    assert.equal(updated.job_status, NOTIFICATION_JOB_STATUSES.SENT);
                    assert.equal(updated.notification_id, result.notification.notificationId);

                    // 동일 선점 토큰의 완료 결과는 두 번째로 저장되지 않습니다.
                    const duplicate = await dispatchScheduleReminderInTransaction(
                        tx,
                        claim
                    );

                    assert.equal(duplicate.status, "SKIPPED");
                }
            }

            throw rollback;
        }, {
            timeout: 30_000,
            isolationLevel: "ReadCommitted",
        }),
        (error: unknown) => error === rollback
    );

    assert.equal(scheduleIds.length, 2);
    assert.equal(notificationIds.length, 1);

    assert.equal(await prisma.schedules.count({
        where: { schedule_id: { in: scheduleIds } },
    }), 0);

    assert.equal(await prisma.notification_jobs.count({
        where: {
            source_type: "SCHEDULE",
            source_id: { in: scheduleIds },
        },
    }), 0);

    assert.equal(await prisma.notifications.count({
        where: { notification_id: { in: notificationIds } },
    }), 0);

    assert.equal(await prisma.notification_recipients.count({
        where: { notification_id: { in: notificationIds } },
    }), 0);

    console.log("[PASS] 개인 일정 작성자 예약 알림 저장");
    console.log("[PASS] 취소된 반복 회차 재검증 및 발송 차단");
    console.log("[PASS] 동일 작업 중복 발송 방지 및 전체 롤백");
}

// 실제 사용자에게 이벤트를 발행하지 않고 테스트 프로세스를 종료합니다.
void main()
    .catch((error) => {
        console.error("예약 발송 서비스 테스트 실패:", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
