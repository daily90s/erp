import {
    prisma,
} from "@/lib/database/prisma";

import {
    NOTIFICATION_WORKER_SETTINGS,
} from "@/features/notification-jobs/policy";

import {
    getScheduleRecurrence,
} from "./recurrence-service";

import {
    lockScheduleForReminder,
    getScheduleReminderMinutes,
    syncScheduleReminderJobsInTransaction,
} from "./reminder-service";

import { withServiceLogging } from "@/lib/logging/service-logger";
import { logger } from "@/lib/logging/logger";

/**
 * 반복 일정 예약 작업 보충 페이지 처리
 *
 * PK 기반 커서로 알림이 설정된 반복 일정만 조회합니다.
 * 한 번에 소수의 일정을 처리하므로 전체 일정을 메모리에 적재하지 않습니다.
 *
 * 일정별 트랜잭션과 원본 행 잠금으로 업무 수정/삭제 요청과 충돌을 방지합니다.
 * 일정 등록 및 수정 시 생성한 예약 작업을 다시 만들지 않습니다.
 */
async function refillRecurringScheduleReminderPage(
    afterScheduleId: number,
    shouldStop: () => boolean = () => false
) {

    const limit = NOTIFICATION_WORKER_SETTINGS.REFILL_PAGE_SIZE;

    const rows = await prisma.schedule_reminders.findMany({
        where: {
            schedule_id: {
                gt: afterScheduleId,
            },
            schedules: {
                schedule_recurrences: {
                    isNot: null,
                },
            },
        },
        orderBy: {
            schedule_id: "asc",
        },
        take: limit,
        select: {
            schedule_id: true,
        },
    });

    let lastScheduleId = afterScheduleId;
    let processed = 0;
    let errors = 0;

    for (const row of rows) {
        if (shouldStop()) {
            break;
        }

        try {
            await prisma.$transaction(async (tx) => {

                if (!await lockScheduleForReminder(tx, row.schedule_id)) {
                    return;
                }

                // 잠금 확보 후 원본 일정 및 알림 설정을 다시 조회합니다.
                const schedule = await tx.schedules.findUnique({
                    where: {
                        schedule_id: row.schedule_id,
                    },
                    select: {
                        schedule_id: true,
                        start_dt: true,
                    },
                });

                if (!schedule) {
                    return;
                }

                const minutes = await getScheduleReminderMinutes(
                    tx,
                    schedule.schedule_id
                );

                if (minutes === null) {
                    return;
                }

                const recurrence = await getScheduleRecurrence(
                    tx,
                    schedule.schedule_id,
                    schedule.start_dt
                );

                if (!recurrence) {
                    return;
                }

                await syncScheduleReminderJobsInTransaction(
                    tx,
                    {
                        schedule_id: schedule.schedule_id,
                        start_dt: schedule.start_dt.toISOString(),
                    },
                    recurrence,
                    minutes,
                    null,
                    false
                );

            }, {
                timeout: NOTIFICATION_WORKER_SETTINGS.TRANSACTION_TIMEOUT_MS,
                isolationLevel: "ReadCommitted",
            });

        } catch (error) {
            /**
             * 특정 일정의 오류가 다른 일정의 예약 보충을 막지 않도록 합니다.
             * 민감한 DB 오류 원문 대신 업무 식별값만 로그에 남깁니다.
             */
            errors++;

            logger.error("반복 예약 보충 실패", error, { module: "SCHEDULES", scheduleId: row.schedule_id });
        }

        lastScheduleId = row.schedule_id;
        processed++;
    }

    return {
        processed,
        errors,
        nextCursor: lastScheduleId,
        // 마지막 페이지까지 처리하면 다음 보충 주기에는 처음부터 조회합니다.
        done: processed === rows.length && rows.length < limit,
    };
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedRefillRecurringScheduleReminderPage = withServiceLogging(
    "SCHEDULES",
    "refillRecurringScheduleReminderPage",
    refillRecurringScheduleReminderPage
);
export { tracedRefillRecurringScheduleReminderPage as refillRecurringScheduleReminderPage };
