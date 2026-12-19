import assert from "node:assert/strict";

import {
    prisma,
} from "../src/lib/database/prisma";

import {
    SCHEDULE_TYPES,
    SCHEDULE_COLORS,
    type ScheduleRecurrence,
} from "../src/features/schedules/types";

import {
    createScheduleRecurrence,
} from "../src/features/schedules/recurrence-service";

import {
    lockScheduleForReminder,
    getScheduleReminderMinutes,
    saveScheduleReminderInTransaction,
    syncScheduleReminderJobsInTransaction,
    cancelScheduleReminderJobsInTransaction,
    replaceScheduleOccurrenceReminderInTransaction,
} from "../src/features/schedules/reminder-service";

import {
    getScheduleOccurrenceStarts,
} from "../src/features/schedules/recurrence-utils";

import {
    getScheduleReminderJobKey,
} from "../src/features/schedules/reminder-utils";

import {
    NOTIFICATION_JOB_STATUSES,
} from "../src/features/notification-jobs/policy";

/**
 * 개발 DB에서 일정 설정 및 반복 예약 작업을 검증합니다.
 *
 * 임시 개인 일정을 생성한 뒤 모든 설정과 작업을 같은 트랜잭션으로 롤백합니다.
 * 기존 일정 및 수신자는 변경하지 않고 실제 알림도 발송하지 않습니다.
 */
async function main(): Promise<void> {
    const user = await prisma.users.findFirst({
        where: {
            is_active: true,
        },
        select: {
            employee_id: true,
        },
    });

    if (!user) {
        throw new Error("테스트에 사용할 활성 사용자 계정이 없습니다.");
    }

    const now = new Date(Math.floor(Date.now() / 1000) * 1000);
    const day = 86_400_000;
    const start = new Date(now.getTime() + 2 * day);

    const recurrence: ScheduleRecurrence = {
        frequency: "DAILY",
        repeat_interval: 1,
        repeat_weekdays: null,
        end_type: "COUNT",
        repeat_until: null,
        repeat_count: 3,
    };

    const rollback = new Error("SCHEDULE_REMINDER_TEST_ROLLBACK");

    let scheduleId = 0;

    await assert.rejects(
        prisma.$transaction(async (tx) => {
            const row = await tx.schedules.create({
                data: {
                    employee_id: user.employee_id,
                    schedule_type: SCHEDULE_TYPES.PERSONAL,
                    schedule_title: "롤백 대상 일정 예약 알림 테스트",
                    start_dt: start,
                    end_dt: new Date(start.getTime() + 3_600_000),
                    is_all_day: false,
                    color_code: SCHEDULE_COLORS.BLUE,
                    create_user: user.employee_id,
                },
            });

            scheduleId = row.schedule_id;

            const schedule = {
                schedule_id: scheduleId,
                start_dt: row.start_dt.toISOString(),
            };

            assert.equal(await lockScheduleForReminder(tx, scheduleId), true);

            assert.equal(
                await getScheduleReminderMinutes(tx, scheduleId),
                null
            );

            await saveScheduleReminderInTransaction(
                tx,
                scheduleId,
                30,
                user.employee_id
            );

            await createScheduleRecurrence(
                tx,
                scheduleId,
                recurrence,
                row.start_dt,
                user.employee_id
            );

            // 실제 반복 계산 결과의 시작값과 조회 종료 제외 규칙 검증
            const starts = getScheduleOccurrenceStarts(
                schedule,
                recurrence,
                now,
                new Date(start.getTime() + 2 * day)
            );

            assert.deepEqual(starts, [
                start.toISOString(),
                new Date(start.getTime() + day).toISOString(),
            ]);

            await syncScheduleReminderJobsInTransaction(
                tx,
                schedule,
                recurrence,
                30,
                user.employee_id,
                false,
                now
            );

            // 보충 작업을 반복 실행해도 동일 회차의 작업 수가 늘어나지 않습니다.
            await syncScheduleReminderJobsInTransaction(
                tx,
                schedule,
                recurrence,
                30,
                null,
                false,
                now
            );

            const jobs = await tx.notification_jobs.findMany({
                where: {
                    source_type: "SCHEDULE",
                    source_id: scheduleId,
                    job_type: "SCHEDULE_REMINDER",
                },
                orderBy: {
                    scheduled_dt: "asc",
                },
            });

            assert.equal(jobs.length, 3);
            assert.equal(jobs[0].job_key, "SINGLE");
            assert.equal(jobs[0].scheduled_dt.getTime(), start.getTime() - 30 * 60_000);

            // 개별 회차 취소 시 다른 예약 작업은 변경하지 않습니다.
            const second = new Date(start.getTime() + day);

            await tx.schedule_recurrence_exceptions.create({
                data: {
                    schedule_id: scheduleId,
                    original_start_dt: second,
                    exception_type: "CANCELLED",
                    create_user: user.employee_id,
                },
            });

            assert.equal(
                await cancelScheduleReminderJobsInTransaction(
                    tx,
                    schedule,
                    user.employee_id,
                    second.toISOString()
                ),
                1
            );

            // 세 번째 회차를 이동해도 원본 키와 작업 ID를 유지합니다.
            const third = new Date(start.getTime() + 2 * day);
            const moved = new Date(third.getTime() + 3_600_000);
            await tx.schedule_recurrence_exceptions.create({
                data: {
                    schedule_id: scheduleId,
                    original_start_dt: third,
                    exception_type: "MODIFIED",
                    override_title: row.schedule_title,
                    override_start_dt: moved,
                    override_end_dt: new Date(moved.getTime() + 3_600_000),
                    override_is_all_day: false,
                    override_color_code: SCHEDULE_COLORS.BLUE,
                    create_user: user.employee_id,
                },
            });

            await replaceScheduleOccurrenceReminderInTransaction(
                tx,
                schedule,
                third.toISOString(),
                moved.toISOString(),
                30,
                user.employee_id
            );

            const movedJob = await tx.notification_jobs.findUniqueOrThrow({
                where: {
                    notification_job_id: jobs[2].notification_job_id,
                },
            });
            assert.equal(movedJob.job_status, NOTIFICATION_JOB_STATUSES.PENDING);
            assert.equal(movedJob.scheduled_dt.getTime(), moved.getTime() - 30 * 60_000);

            // 전체 알림 시간을 변경해도 취소된 회차는 다시 살아나지 않습니다.
            await saveScheduleReminderInTransaction(
                tx,
                scheduleId,
                0,
                user.employee_id
            );
            await syncScheduleReminderJobsInTransaction(
                tx,
                schedule,
                recurrence,
                0,
                user.employee_id,
                true,
                now
            );

            const pending = await tx.notification_jobs.findMany({
                where: {
                    source_type: "SCHEDULE",
                    source_id: scheduleId,
                    job_status: NOTIFICATION_JOB_STATUSES.PENDING,
                },
            });

            assert.equal(pending.length, 2);
            assert.equal(pending.some((job) =>
                job.job_key === getScheduleReminderJobKey(
                    schedule.start_dt,
                    second.toISOString()
                )
            ), false);
            assert.equal(
                pending.find((job) => job.job_key === "SINGLE")?.scheduled_dt.getTime(),
                start.getTime()
            );

            // 알림 안 함: 설정 삭제 및 모든 미발송 예약 작업 취소
            await saveScheduleReminderInTransaction(
                tx,
                scheduleId,
                null,
                user.employee_id
            );
            await syncScheduleReminderJobsInTransaction(
                tx,
                schedule,
                recurrence,
                null,
                user.employee_id,
                true,
                now
            );

            assert.equal(await getScheduleReminderMinutes(tx, scheduleId), null);
            assert.equal(await tx.notification_jobs.count({
                where: {
                    source_type: "SCHEDULE",
                    source_id: scheduleId,
                    job_status: NOTIFICATION_JOB_STATUSES.PENDING,
                },
            }), 0);

            throw rollback;
        }, {
            timeout: 30_000,
        }),
        (error: unknown) => error === rollback
    );

    assert.ok(scheduleId > 0);
    assert.equal(await prisma.schedules.count({
        where: { schedule_id: scheduleId },
    }), 0);
    assert.equal(await prisma.schedule_reminders.count({
        where: { schedule_id: scheduleId },
    }), 0);
    assert.equal(await prisma.notification_jobs.count({
        where: {
            source_type: "SCHEDULE",
            source_id: scheduleId,
        },
    }), 0);

    console.log("[PASS] 반복 회차 생성 및 예약 중복 방지");
    console.log("[PASS] 개별 회차 이동·취소 및 전체 알림 시간 변경");
    console.log("[PASS] 알림 안 함 설정 및 미발송 작업 취소");
    console.log("[PASS] 일정, 알림 설정 및 예약 작업 전체 롤백");
}

// 실패 시 종료 코드를 설정하고 Prisma 연결을 정리합니다.
void main()
    .catch((error) => {
        console.error("일정 예약 알림 서비스 테스트 실패:", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
