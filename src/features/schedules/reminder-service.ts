import type {
    Prisma,
} from "@/generated/prisma/client";

import {
    NOTIFICATION_SOURCE_TYPES,
} from "@/features/notifications/policy";

import {
    NOTIFICATION_JOB_TYPES,
    NOTIFICATION_JOB_STATUSES,
} from "@/features/notification-jobs/policy";

import {
    scheduleNotificationJobInTransaction,
    cancelNotificationJobsInTransaction,
} from "@/features/notification-jobs/service";

import type {
    Schedule,
    ScheduleRecurrence,
} from "./types";

import {
    isScheduleReminderMinutes,
    type ScheduleReminderMinutes,
} from "./reminder-policy";

import {
    getScheduleOccurrenceStarts,
} from "./recurrence-utils";

import {
    buildScheduleReminderPlan,
    getScheduleReminderJobKey,
    getScheduleReminderWindow,
    getReminderOccurrences,
} from "./reminder-utils";

import { withServiceLogging } from "@/lib/logging/service-logger";

/** 예약 작업 계산에 필요한 원본 일정 정보 */
type ReminderSchedule = Pick<
    Schedule,
    "schedule_id" | "start_dt"
>;

/** 일정 업무의 공통 예약 작업 식별 정보 */
function getReminderSource(scheduleId: number) {
    return {
        sourceType: NOTIFICATION_SOURCE_TYPES.SCHEDULE,
        sourceId: scheduleId,
        jobType: NOTIFICATION_JOB_TYPES.SCHEDULE_REMINDER,
    };
}

/**
 * 예약 작업과 일정 변경의 동시 실행 방지
 *
 * 기존 일정 수정·삭제와 예약 작업 실행기는
 * 원본 일정 행을 먼저 잠근 후 예약 작업을 변경해야 합니다.
 * 트랜잭션 종료 시 잠금은 자동 해제됩니다.
 */
async function lockScheduleForReminder(
    tx: Prisma.TransactionClient,
    scheduleId: number
): Promise<boolean> {
    const rows = await tx.$queryRaw<{ schedule_id: number }[]>`
        SELECT schedule_id
        FROM schedules
        WHERE schedule_id = ${scheduleId}
        FOR UPDATE
    `;

    return rows.length === 1;
}

/**
 * 일정별 예약 알림 설정 조회
 *
 * 행이 없으면 알림 안 함을 의미합니다.
 * DB에 저장된 숫자도 허용된 알림 시간인지 확인합니다.
 */
async function getScheduleReminderMinutes(
    tx: Prisma.TransactionClient,
    scheduleId: number
): Promise<ScheduleReminderMinutes | null> {
    const row = await tx.schedule_reminders.findUnique({
        where: {
            schedule_id: scheduleId,
        },
        select: {
            reminder_minutes: true,
        },
    });

    if (!row) {
        return null;
    }

    if (!isScheduleReminderMinutes(row.reminder_minutes)) {
        throw new Error("올바르지 않은 일정 알림 설정이 저장되어 있습니다.");
    }

    return row.reminder_minutes;
}

/**
 * 일정 예약 알림 설정 저장
 *
 * 미전달은 기존 설정 유지, NULL은 알림 설정 삭제,
 * 숫자는 분 단위 알림 시간의 등록 또는 변경입니다.
 */
async function saveScheduleReminderInTransaction(
    tx: Prisma.TransactionClient,
    scheduleId: number,
    minutes: ScheduleReminderMinutes | null | undefined,
    actorEmployeeId: number
): Promise<void> {

    if (minutes === undefined) {
        return;
    }

    if (minutes === null) {
        await tx.schedule_reminders.deleteMany({
            where: {
                schedule_id: scheduleId,
            },
        });

        return;
    }

    if (!isScheduleReminderMinutes(minutes)) {
        throw new Error("올바르지 않은 일정 알림 시간입니다.");
    }

    await tx.schedule_reminders.upsert({
        where: {
            schedule_id: scheduleId,
        },
        create: {
            schedule_id: scheduleId,
            reminder_minutes: minutes,
            create_user: actorEmployeeId,
        },
        update: {
            reminder_minutes: minutes,
            update_user: actorEmployeeId,
            update_dt: new Date(),
        },
    });
}

/**
 * 일정 전체 또는 특정 반복 회차의 미발송 예약 작업 취소
 *
 * 회차 취소 시 실제 이동된 날짜가 아닌 원본 회차 시작값을 사용합니다.
 * 이미 발송한 공통 알림과 예약 작업 이력은 유지합니다.
 */
async function cancelScheduleReminderJobsInTransaction(
    tx: Prisma.TransactionClient,
    schedule: ReminderSchedule,
    actorEmployeeId: number | null,
    originalStartDt?: string
): Promise<number> {
    return cancelNotificationJobsInTransaction(tx, {
        ...getReminderSource(schedule.schedule_id),
        actorEmployeeId,
        ...(originalStartDt === undefined
            ? {}
            : {
                jobKey: getScheduleReminderJobKey(
                    schedule.start_dt,
                    originalStartDt
                ),
            }),
    });
}

/**
 * 단일 또는 반복 일정의 알림 예약 작업 동기화
 *
 * replaceExisting=true는 원본 기간, 반복 규칙 또는 알림 설정이
 * 실제 변경된 경우에만 사용합니다. 기존 미발송 작업을 취소하고 재계산합니다.
 *
 * false는 최초 생성 및 주기적인 예약 작업 보충에 사용합니다.
 * 이미 준비된 작업은 다시 등록하지 않으므로 실패 횟수나 선점이 초기화되지 않습니다.
 * 반복 일정은 발송일 기준 앞으로 7일만 예약하고, 먼 미래의 원본 회차는 별도로 보존합니다.
 *
 * 호출자는 원본 일정 행을 잠근 트랜잭션에서 최신 일정 정보를 전달해야 합니다.
 * 작업에는 날짜 및 알림 시간만 저장하며, 수신자와 본문은 발송 시점에 다시 조회합니다.
 */
async function syncScheduleReminderJobsInTransaction(
    tx: Prisma.TransactionClient,
    schedule: ReminderSchedule,
    recurrence: ScheduleRecurrence | null,
    minutes: ScheduleReminderMinutes | null,
    actorEmployeeId: number | null,
    replaceExisting: boolean = false,
    now: Date = new Date()
): Promise<void> {

    if (replaceExisting) {
        await cancelScheduleReminderJobsInTransaction(
            tx,
            schedule,
            actorEmployeeId
        );
    }

    if (minutes === null) {
        return;
    }

    if (!isScheduleReminderMinutes(minutes)) {
        throw new Error("올바르지 않은 일정 알림 시간입니다.");
    }

    let occurrences: {
        originalStartDt: string | null;
        startDt: string;
    }[];

    if (!recurrence) {
        // 단일 일정은 일시가 멀리 있어도 하나의 예약 작업만 등록합니다.
        occurrences = [{
            originalStartDt: null,
            startDt: schedule.start_dt,
        }];
    } else {
        const window = getScheduleReminderWindow(
            now,
            minutes
        );

        const starts = getScheduleOccurrenceStarts(
            schedule,
            recurrence,
            window.from,
            window.to
        );

        // 원본이 기간 안에 있거나 기간 안으로 이동한 예외만 조회합니다.
        // 최초 원본 회차는 먼 미래의 단일/반복 전환도 고려하여 추가 조회합니다.
        const exceptions = await tx.schedule_recurrence_exceptions.findMany({
            where: {
                schedule_id: schedule.schedule_id,
                OR: [
                    {
                        original_start_dt: {
                            gte: window.from,
                            lt: window.to,
                        },
                    },
                    {
                        override_start_dt: {
                            gte: window.from,
                            lt: window.to,
                        },
                    },
                    {
                        original_start_dt: new Date(schedule.start_dt),
                    },
                ],
            },
            select: {
                original_start_dt: true,
                exception_type: true,
                override_start_dt: true,
            },
        });

        occurrences = getReminderOccurrences(
            starts,
            exceptions,
            window.from,
            window.to
        );

        // 먼 미래 최초 회차도 SINGLE 키로 준비하여 단일 일정 전환 시 이력을 보존합니다.
        const first = exceptions.find((item) =>
            item.original_start_dt.getTime() === new Date(schedule.start_dt).getTime()
        );

        const firstStart = first?.override_start_dt ??
            new Date(schedule.start_dt);

        if (
            first?.exception_type !== "CANCELLED" &&
            firstStart.getTime() >= window.to.getTime()
        ) {
            occurrences.push({
                originalStartDt: schedule.start_dt,
                startDt: firstStart.toISOString(),
            });
        }
    }

    // 취소·만료된 회차를 제외하고 업무별 예약 정보 계산
    const plans = occurrences.flatMap((occurrence) => {
        const plan = buildScheduleReminderPlan(
            schedule.start_dt,
            occurrence.originalStartDt,
            occurrence.startDt,
            minutes,
            now
        );

        return plan === null ? [] : [plan];
    });

    if (!plans.length) {
        return;
    }

    // 기존 예약 작업을 일괄 조회하여 불필요한 등록 요청을 줄입니다.
    const existing = await tx.notification_jobs.findMany({
        where: {
            source_type: NOTIFICATION_SOURCE_TYPES.SCHEDULE,
            source_id: schedule.schedule_id,
            job_type: NOTIFICATION_JOB_TYPES.SCHEDULE_REMINDER,
            job_key: {
                in: plans.map((plan) => plan.jobKey),
            },
        },
        select: {
            job_key: true,
            job_status: true,
            scheduled_dt: true,
        },
    });

    const existingByKey = new Map(
        existing.map((row) => [row.job_key, row])
    );

    for (const plan of plans) {
        const previous = existingByKey.get(plan.jobKey);

        // 성공 이력은 일정 변경 및 반복 알림 보충 모두 재발송하지 않습니다.
        if (previous?.job_status === NOTIFICATION_JOB_STATUSES.SENT) {
            continue;
        }

        /**
         * 유효한 미래 회차가 다시 조회 범위에 들어온 경우
         * 이전 업무 변경으로 취소된 작업을 동일 키로 복원합니다.
         * 이미 만료되었거나 실패한 작업은 주기적인 보충에서 재시도하지 않습니다.
         */
        const restoreCancelled = (
            previous?.job_status === NOTIFICATION_JOB_STATUSES.CANCELLED &&
            (
                plan.scheduledDt.getTime() > now.getTime() ||
                previous.scheduled_dt.getTime() !== plan.scheduledDt.getTime()
            )
        );

        if (
            previous &&
            !replaceExisting &&
            !restoreCancelled
        ) {
            continue;
        }

        await scheduleNotificationJobInTransaction(tx, {
            ...getReminderSource(schedule.schedule_id),
            ...plan,
            actorEmployeeId,
            replaceExisting: replaceExisting || restoreCancelled,
        });
    }
}

/**
 * 특정 반복 회차의 예약 시각 변경
 *
 * 다른 회차의 작업 및 전체 알림 설정은 변경하지 않습니다.
 * 기존 선점을 무효화하고 이동된 시작 시각을 기준으로 예약합니다.
 */
async function replaceScheduleOccurrenceReminderInTransaction(
    tx: Prisma.TransactionClient,
    schedule: ReminderSchedule,
    originalStartDt: string,
    newStartDt: string,
    minutes: ScheduleReminderMinutes | null,
    actorEmployeeId: number
): Promise<void> {

    if (minutes === null) {
        return;
    }

    await cancelScheduleReminderJobsInTransaction(
        tx,
        schedule,
        actorEmployeeId,
        originalStartDt
    );

    const plan = buildScheduleReminderPlan(
        schedule.start_dt,
        originalStartDt,
        newStartDt,
        minutes,
        new Date()
    );

    if (!plan) {
        return;
    }

    await scheduleNotificationJobInTransaction(tx, {
        ...getReminderSource(schedule.schedule_id),
        ...plan,
        actorEmployeeId,
        replaceExisting: true,
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedLockScheduleForReminder = withServiceLogging(
    "SCHEDULES",
    "lockScheduleForReminder",
    lockScheduleForReminder
);
export { tracedLockScheduleForReminder as lockScheduleForReminder };

const tracedGetScheduleReminderMinutes = withServiceLogging(
    "SCHEDULES",
    "getScheduleReminderMinutes",
    getScheduleReminderMinutes
);
export { tracedGetScheduleReminderMinutes as getScheduleReminderMinutes };

const tracedSaveScheduleReminderInTransaction = withServiceLogging(
    "SCHEDULES",
    "saveScheduleReminderInTransaction",
    saveScheduleReminderInTransaction
);
export { tracedSaveScheduleReminderInTransaction as saveScheduleReminderInTransaction };

const tracedCancelScheduleReminderJobsInTransaction = withServiceLogging(
    "SCHEDULES",
    "cancelScheduleReminderJobsInTransaction",
    cancelScheduleReminderJobsInTransaction
);
export { tracedCancelScheduleReminderJobsInTransaction as cancelScheduleReminderJobsInTransaction };

const tracedSyncScheduleReminderJobsInTransaction = withServiceLogging(
    "SCHEDULES",
    "syncScheduleReminderJobsInTransaction",
    syncScheduleReminderJobsInTransaction
);
export { tracedSyncScheduleReminderJobsInTransaction as syncScheduleReminderJobsInTransaction };

const tracedReplaceScheduleOccurrenceReminderInTransaction = withServiceLogging(
    "SCHEDULES",
    "replaceScheduleOccurrenceReminderInTransaction",
    replaceScheduleOccurrenceReminderInTransaction
);
export { tracedReplaceScheduleOccurrenceReminderInTransaction as replaceScheduleOccurrenceReminderInTransaction };
