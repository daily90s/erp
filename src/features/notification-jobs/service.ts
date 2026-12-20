import {
    randomUUID,
} from "node:crypto";

import {
    Prisma,
} from "@/generated/prisma/client";

import {
    areActiveBuiltinCodes,
} from "@/features/common-codes/service";

import {
    createNotificationInTransaction,
} from "@/features/notifications/service";

import {
    isNotificationId,
    NOTIFICATION_SOURCE_TYPES,
    NOTIFICATION_TYPES,
} from "@/features/notifications/policy";

import type {
    CreateNotificationInput,
    CreatedNotificationResult,
} from "@/features/notifications/types";

import {
    NOTIFICATION_JOB_TYPES,
    NOTIFICATION_JOB_STATUSES as STATUS,
    NOTIFICATION_JOB_SETTINGS as SETTINGS,
} from "./policy";

import {
    normalizeNotificationJobInput,
    validateCancelNotificationJobs,
    toJobDate,
    getNotificationJobFailurePlan,
    NotificationJobError,
} from "./validation";

import type {
    ScheduleNotificationJobInput,
    CancelNotificationJobsInput,
    ClaimedNotificationJob,
} from "./types";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 예약 알림 작업 등록 또는 변경
 *
 * 호출자는 원본 업무 행을 잠근 트랜잭션에서 호출해야 합니다.
 * 업무 설정과 예약 작업이 동일한 트랜잭션에 반영되며,
 * 같은 업무/유형/키의 작업은 DB 고유 제약조건으로 중복을 방지합니다.
 *
 * 일반 등록은 기존 작업을 유지합니다.
 * 변경 요청은 발송되지 않은 작업만 초기화하며 SENT 이력은 보존합니다.
 */
async function scheduleNotificationJobInTransaction(
    tx: Prisma.TransactionClient,
    input: ScheduleNotificationJobInput
): Promise<number> {

    const values = normalizeNotificationJobInput(input);

    // 등록되는 유형과 작업 상태가 활성 공통코드인지 일괄 검증
    if (!await areActiveBuiltinCodes(tx, [
        ["NOTIFICATION_SOURCE_TYPE", values.sourceType],
        ["NOTIFICATION_JOB_TYPE", values.jobType],
        ["NOTIFICATION_JOB_STATUS", STATUS.PENDING],
    ])) {
        throw new NotificationJobError("등록 및 활성화된 예약 알림 코드가 아닙니다.");
    }

    const key = {
        source_type: values.sourceType,
        source_id: values.sourceId,
        job_type: values.jobType,
        job_key: values.jobKey,
    };

    const payload = values.payload ?? Prisma.DbNull;

    // 기존 작업이 있으면 ID를 반환하고 변경하지 않습니다.
    const job = await tx.notification_jobs.upsert({
        where: {
            source_type_source_id_job_type_job_key: key,
        },
        create: {
            ...key,
            job_payload: payload,
            scheduled_dt: values.scheduledDt,
            next_attempt_dt: values.scheduledDt,
            expire_dt: values.expireDt,
            job_status: STATUS.PENDING,
            create_user: values.actorEmployeeId,
        },
        update: {},
        select: {
            notification_job_id: true,
        },
    });

    /**
     * 업무 설정이 실제로 변경된 경우 예약 정보를 갱신합니다.
     *
     * 이전 선점 토큰을 제거하여 변경 전 실행기가 발송하지 못하게 합니다.
     * 발송 완료된 작업은 예약 시각이 바뀌더라도 재발송하지 않습니다.
     */
    if (values.replaceExisting) {
        await tx.notification_jobs.updateMany({
            where: {
                notification_job_id: job.notification_job_id,
                job_status: {
                    in: [
                        STATUS.PENDING,
                        STATUS.PROCESSING,
                        STATUS.CANCELLED,
                        STATUS.FAILED,
                    ],
                },
                notification_id: null,
            },
            data: {
                job_payload: payload,
                scheduled_dt: values.scheduledDt,
                next_attempt_dt: values.scheduledDt,
                expire_dt: values.expireDt,
                job_status: STATUS.PENDING,
                failure_count: 0,
                last_error: null,
                claim_token: null,
                claim_expire_dt: null,
                sent_dt: null,
                update_user: values.actorEmployeeId,
                update_dt: toJobDate(new Date()),
            },
        });
    }

    return job.notification_job_id;
}

/**
 * 원본 업무의 미발송 예약 작업 취소
 *
 * 원본 삭제, 알림 설정 해제, 반복 회차 삭제 등에 사용합니다.
 * 실행 중 작업도 선점 토큰을 제거하여 이후 발송을 차단합니다.
 * 발송 완료 및 실패 이력은 삭제하지 않습니다.
 */
async function cancelNotificationJobsInTransaction(
    tx: Prisma.TransactionClient,
    input: CancelNotificationJobsInput
): Promise<number> {

    validateCancelNotificationJobs(input);

    const result = await tx.notification_jobs.updateMany({
        where: {
            source_type: input.sourceType,
            source_id: input.sourceId,
            job_type: input.jobType,
            ...(input.jobKey === undefined
                ? {}
                : { job_key: input.jobKey }),
            job_status: {
                in: [
                    STATUS.PENDING,
                    STATUS.PROCESSING,
                ],
            },
            notification_id: null,
        },
        data: {
            job_status: STATUS.CANCELLED,
            claim_token: null,
            claim_expire_dt: null,
            update_user: input.actorEmployeeId ?? null,
            update_dt: toJobDate(new Date()),
        },
    });

    return result.count;
}

/**
 * 실행 가능한 작업 식별값 조회
 *
 * 대기 작업과 선점 만료 작업을 별도 인덱스로 조회한 뒤
 * 오래 대기한 작업부터 제한된 수만큼 반환합니다.
 *
 * 이 조회는 작업을 선점하지 않습니다.
 * 여러 실행기가 같은 ID를 조회하더라도 실제 선점에서 경쟁을 제어합니다.
 */
async function getDueNotificationJobIds(
    tx: Prisma.TransactionClient,
    limit: number = SETTINGS.DEFAULT_BATCH_SIZE,
    now: Date = new Date()
): Promise<number[]> {

    if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > SETTINGS.MAX_BATCH_SIZE
    ) {
        throw new NotificationJobError("유효하지 않은 예약 작업 조회 개수입니다.");
    }

    const current = toJobDate(now);

    const [pending, expiredClaims] = await Promise.all([
        tx.notification_jobs.findMany({
            where: {
                job_status: STATUS.PENDING,
                next_attempt_dt: {
                    lte: current,
                },
            },
            orderBy: [
                { next_attempt_dt: "asc" },
                { notification_job_id: "asc" },
            ],
            take: limit,
            select: {
                notification_job_id: true,
                next_attempt_dt: true,
            },
        }),
        tx.notification_jobs.findMany({
            where: {
                job_status: STATUS.PROCESSING,
                claim_expire_dt: {
                    lte: current,
                },
            },
            orderBy: [
                { claim_expire_dt: "asc" },
                { notification_job_id: "asc" },
            ],
            take: limit,
            select: {
                notification_job_id: true,
                claim_expire_dt: true,
            },
        }),
    ]);

    const candidates = [
        ...pending.map((job) => ({
            id: job.notification_job_id,
            due: job.next_attempt_dt.getTime(),
        })),
        ...expiredClaims.map((job) => ({
            id: job.notification_job_id,
            due: job.claim_expire_dt?.getTime() ?? current.getTime(),
        })),
    ];

    return candidates
        .sort((a, b) => a.due - b.due || a.id - b.id)
        .slice(0, limit)
        .map((job) => job.id);
}

/**
 * 예약 작업 실행 선점
 *
 * 작업 상태와 만료 시각을 UPDATE 조건에 포함하여
 * 동일 작업을 두 실행기가 동시에 선점하지 못하도록 합니다.
 *
 * 호출자는 짧은 독립 트랜잭션에서 선점 후 즉시 커밋해야 합니다.
 * 업무 처리 및 알림 생성은 이후 별도의 트랜잭션에서 실행합니다.
 */
async function claimNotificationJobInTransaction(
    tx: Prisma.TransactionClient,
    notificationJobId: number,
    now: Date = new Date()
): Promise<ClaimedNotificationJob | null> {

    if (!isNotificationId(notificationJobId)) {
        throw new NotificationJobError("유효하지 않은 예약 작업 ID입니다.");
    }

    const current = toJobDate(now);

    // 최초 실행 또는 재시도 가능 상태
    const pending = {
        job_status: STATUS.PENDING,
        next_attempt_dt: {
            lte: current,
        },
    };

    // 기존 실행기가 종료되거나 선점 시간이 만료된 상태
    const stale = {
        job_status: STATUS.PROCESSING,
        claim_expire_dt: {
            lte: current,
        },
    };

    const base = {
        notification_job_id: notificationJobId,
        notification_id: null,
    };

    const eligible = {
        ...base,
        OR: [pending, stale],
    };

    // 발송 허용 만료 시각을 지난 작업은 발송하지 않습니다.
    const expired = await tx.notification_jobs.updateMany({
        where: {
            ...eligible,
            expire_dt: {
                lte: current,
            },
        },
        data: {
            job_status: STATUS.CANCELLED,
            last_error: "발송 허용 시간이 만료되었습니다.",
            claim_token: null,
            claim_expire_dt: null,
            update_user: null,
            update_dt: current,
        },
    });

    if (expired.count > 0) {
        return null;
    }

    const notExpired = {
        OR: [
            { expire_dt: null },
            { expire_dt: { gt: current } },
        ],
    };

    /**
     * 선점 만료도 실패로 계산합니다.
     * 이미 실패 한도 직전에 도달한 작업은 다시 실행하지 않습니다.
     */
    const exhausted = await tx.notification_jobs.updateMany({
        where: {
            ...base,
            ...stale,
            ...notExpired,
            failure_count: {
                gte: SETTINGS.MAX_FAILURE_COUNT - 1,
            },
        },
        data: {
            job_status: STATUS.FAILED,
            failure_count: {
                increment: 1,
            },
            last_error: "작업 실행 선점 시간이 만료되었습니다.",
            claim_token: null,
            claim_expire_dt: null,
            update_user: null,
            update_dt: current,
        },
    });

    if (exhausted.count > 0) {
        return null;
    }

    const claimToken = randomUUID();
    const claimExpireDt = toJobDate(new Date(
        current.getTime() + SETTINGS.CLAIM_DURATION_MS
    ));

    const claimData = {
        job_status: STATUS.PROCESSING,
        claim_token: claimToken,
        claim_expire_dt: claimExpireDt,
        update_user: null,
        update_dt: current,
    };

    // 대기 작업을 먼저 원자적으로 선점
    const first = await tx.notification_jobs.updateMany({
        where: {
            ...base,
            ...pending,
            ...notExpired,
            failure_count: {
                lt: SETTINGS.MAX_FAILURE_COUNT,
            },
        },
        data: claimData,
    });

    // 대기 작업이 아니면 만료된 이전 선점을 회수
    if (first.count === 0) {
        const recovered = await tx.notification_jobs.updateMany({
            where: {
                ...base,
                ...stale,
                ...notExpired,
                failure_count: {
                    lt: SETTINGS.MAX_FAILURE_COUNT - 1,
                },
            },
            data: {
                ...claimData,
                failure_count: {
                    increment: 1,
                },
                last_error: "이전 작업 실행 선점 시간이 만료되었습니다.",
            },
        });

        if (recovered.count === 0) {
            return null;
        }
    }

    // 선점에 성공한 최신 작업 정보를 조회합니다.
    const job = await tx.notification_jobs.findUniqueOrThrow({
        where: {
            notification_job_id: notificationJobId,
        },
    });

    if (
        job.source_type !== NOTIFICATION_SOURCE_TYPES.SCHEDULE ||
        job.job_type !== NOTIFICATION_JOB_TYPES.SCHEDULE_REMINDER
    ) {
        // 미지원 작업은 이후 실제 발송 로직으로 전달하지 않습니다.
        await tx.notification_jobs.updateMany({
            where: {
                ...base,
                claim_token: claimToken,
            },
            data: {
                job_status: STATUS.FAILED,
                last_error: "지원하지 않는 예약 알림 업무 또는 작업 유형입니다.",
                claim_token: null,
                claim_expire_dt: null,
                update_dt: current,
            },
        });

        return null;
    }

    return {
        notificationJobId,
        sourceType: job.source_type,
        sourceId: job.source_id,
        jobType: job.job_type,
        jobKey: job.job_key,
        payload: job.job_payload,
        scheduledDt: job.scheduled_dt,
        expireDt: job.expire_dt,
        failureCount: job.failure_count,
        claimToken,
        claimExpireDt,
    };
}

/**
 * 현재 실행기의 선점 권한 확인 조건
 *
 * 이전 실행기, 변경 또는 취소된 작업, 이미 발송된 작업의
 * 추가 상태 변경을 차단합니다.
 */
function getClaimWhere(
    claim: ClaimedNotificationJob,
    now: Date
): Prisma.notification_jobsWhereInput {
    return {
        notification_job_id: claim.notificationJobId,
        notification_id: null,
        job_status: STATUS.PROCESSING,
        source_type: claim.sourceType,
        source_id: claim.sourceId,
        job_type: claim.jobType,
        job_key: claim.jobKey,
        claim_token: claim.claimToken,
        claim_expire_dt: {
            gt: now,
        },
        failure_count: claim.failureCount,
    };
}

/**
 * 예약 알림 생성 및 발송 완료 처리
 *
 * 호출자는 먼저 원본 업무의 행을 잠그고 최신 일정 및 수신자를
 * 검증해야 합니다. 잠금 순서는 항상 업무 원본 이후 예약 작업입니다.
 *
 * 작업 상태 변경, 공통 알림/수신자 저장, 알림 ID 연결을
 * 하나의 트랜잭션에 포함합니다.
 *
 * 반환 결과는 외부 트랜잭션 커밋 후 publishCreatedNotification에 전달합니다.
 * 이 함수에서는 Redis 이벤트를 발행하지 않습니다.
 */
async function completeNotificationJobInTransaction(
    tx: Prisma.TransactionClient,
    claim: ClaimedNotificationJob,
    input: CreateNotificationInput,
    now: Date = new Date()
): Promise<CreatedNotificationResult | null> {

    if (
        input.sourceType !== claim.sourceType ||
        input.sourceId !== claim.sourceId ||
        (
            claim.jobType === NOTIFICATION_JOB_TYPES.SCHEDULE_REMINDER &&
            input.notificationType !== NOTIFICATION_TYPES.SCHEDULE_REMINDER
        )
    ) {
        throw new NotificationJobError("예약 작업과 발송 알림의 원본 업무 또는 유형이 일치하지 않습니다.");
    }

    const current = toJobDate(now);

    /**
     * 현재 선점 권한으로 발송 상태를 변경하여 작업 행을 잠급니다.
     * 이후 저장에서 오류가 발생하면 SENT 상태도 함께 롤백됩니다.
     */
    const claimed = await tx.notification_jobs.updateMany({
        where: {
            ...getClaimWhere(claim, current),
            OR: [
                { expire_dt: null },
                { expire_dt: { gt: current } },
            ],
        },
        data: {
            job_status: STATUS.SENT,
            sent_dt: current,
            claim_token: null,
            claim_expire_dt: null,
            last_error: null,
            update_user: null,
            update_dt: current,
        },
    });

    if (claimed.count === 0) {
        return null;
    }

    // 중첩 트랜잭션 및 실시간 이벤트 발행 없이 알림과 수신자를 저장합니다.
    const result = await createNotificationInTransaction(
        tx,
        input
    );

    // 실제 발송한 공통 알림과 예약 작업을 연결합니다.
    await tx.notification_jobs.update({
        where: {
            notification_job_id: claim.notificationJobId,
        },
        data: {
            notification_id: result.notificationId,
        },
    });

    return result;
}

/**
 * 실행 중 원본 삭제, 대상 없음 등으로 발송할 수 없는 작업 취소
 *
 * 선점 권한이 없는 실행기는 작업을 취소할 수 없습니다.
 */
async function cancelClaimedNotificationJobInTransaction(
    tx: Prisma.TransactionClient,
    claim: ClaimedNotificationJob,
    now: Date = new Date()
): Promise<boolean> {

    const current = toJobDate(now);

    const result = await tx.notification_jobs.updateMany({
        where: getClaimWhere(claim, current),
        data: {
            job_status: STATUS.CANCELLED,
            claim_token: null,
            claim_expire_dt: null,
            update_user: null,
            update_dt: current,
        },
    });

    return result.count === 1;
}

/**
 * 예약 작업 실패 및 재시도 처리
 *
 * 발송 트랜잭션이 롤백된 이후 별도 트랜잭션으로 호출합니다.
 * DB 접속 정보나 SQL 등의 민감한 오류 원문은 전달하지 말고
 * 업무 실행기가 분류한 일반적인 오류 설명만 전달합니다.
 */
async function failNotificationJobInTransaction(
    tx: Prisma.TransactionClient,
    claim: ClaimedNotificationJob,
    message: string,
    now: Date = new Date()
): Promise<boolean> {

    const current = toJobDate(now);
    const plan = getNotificationJobFailurePlan(
        claim.failureCount,
        current,
        claim.expireDt
    );

    const lastError = message.trim()
        .slice(0, SETTINGS.MAX_ERROR_LENGTH) ||
        "예약 알림 발송 처리에 실패했습니다.";

    const result = await tx.notification_jobs.updateMany({
        where: getClaimWhere(claim, current),
        data: {
            job_status: plan.status,
            failure_count: plan.failureCount,
            next_attempt_dt: plan.nextAttemptDt,
            last_error: lastError,
            claim_token: null,
            claim_expire_dt: null,
            update_user: null,
            update_dt: current,
        },
    });

    return result.count === 1;
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedScheduleNotificationJobInTransaction = withServiceLogging(
    "NOTIFICATION_JOBS",
    "scheduleNotificationJobInTransaction",
    scheduleNotificationJobInTransaction
);
export { tracedScheduleNotificationJobInTransaction as scheduleNotificationJobInTransaction };

const tracedCancelNotificationJobsInTransaction = withServiceLogging(
    "NOTIFICATION_JOBS",
    "cancelNotificationJobsInTransaction",
    cancelNotificationJobsInTransaction
);
export { tracedCancelNotificationJobsInTransaction as cancelNotificationJobsInTransaction };

const tracedGetDueNotificationJobIds = withServiceLogging(
    "NOTIFICATION_JOBS",
    "getDueNotificationJobIds",
    getDueNotificationJobIds
);
export { tracedGetDueNotificationJobIds as getDueNotificationJobIds };

const tracedClaimNotificationJobInTransaction = withServiceLogging(
    "NOTIFICATION_JOBS",
    "claimNotificationJobInTransaction",
    claimNotificationJobInTransaction
);
export { tracedClaimNotificationJobInTransaction as claimNotificationJobInTransaction };

const tracedCompleteNotificationJobInTransaction = withServiceLogging(
    "NOTIFICATION_JOBS",
    "completeNotificationJobInTransaction",
    completeNotificationJobInTransaction
);
export { tracedCompleteNotificationJobInTransaction as completeNotificationJobInTransaction };

const tracedCancelClaimedNotificationJobInTransaction = withServiceLogging(
    "NOTIFICATION_JOBS",
    "cancelClaimedNotificationJobInTransaction",
    cancelClaimedNotificationJobInTransaction
);
export { tracedCancelClaimedNotificationJobInTransaction as cancelClaimedNotificationJobInTransaction };

const tracedFailNotificationJobInTransaction = withServiceLogging(
    "NOTIFICATION_JOBS",
    "failNotificationJobInTransaction",
    failNotificationJobInTransaction
);
export { tracedFailNotificationJobInTransaction as failNotificationJobInTransaction };
