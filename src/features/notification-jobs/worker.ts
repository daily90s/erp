import {
    prisma,
} from "@/lib/database/prisma";

import {
    publishCreatedNotification,
} from "@/features/notifications/service";

import type {
    CreatedNotificationResult,
} from "@/features/notifications/types";

import {
    dispatchScheduleReminderInTransaction,
} from "@/features/schedules/reminder-dispatch-service";

import {
    getDueNotificationJobIds,
    claimNotificationJobInTransaction,
    failNotificationJobInTransaction,
    cancelClaimedNotificationJobInTransaction,
} from "./service";

import {
    NOTIFICATION_JOB_TYPES,
    NOTIFICATION_WORKER_SETTINGS,
} from "./policy";

import type {
    ClaimedNotificationJob,
    NotificationJobDispatchResult,
} from "./types";

import { logger } from "@/lib/logging/logger";

/**
 * 공통 예약 작업 업무 유형별 실행
 *
 * 업무별 실행기를 분리하여 전자결재 등 새로운 유형에 대응합니다.
 * 업무 처리와 공통 알림 저장은 같은 트랜잭션으로 진행합니다.
 */
async function dispatchNotificationJob(
    claim: ClaimedNotificationJob
): Promise<NotificationJobDispatchResult> {

    return prisma.$transaction(async (tx) => {

        switch (claim.jobType) {
            case NOTIFICATION_JOB_TYPES.SCHEDULE_REMINDER:
                return dispatchScheduleReminderInTransaction(
                    tx,
                    claim
                );

            default: {
                // 정의되지 않은 작업은 실제 알림을 발송하지 않습니다.
                const cancelled = await cancelClaimedNotificationJobInTransaction(
                    tx,
                    claim
                );

                return {
                    status: cancelled ? "CANCELLED" : "SKIPPED",
                };
            }
        }
    }, {
        timeout: NOTIFICATION_WORKER_SETTINGS.TRANSACTION_TIMEOUT_MS,
        isolationLevel: "ReadCommitted",
    });
}

/**
 * 발송 가능한 예약 작업 한 배치 처리
 *
 * 1. 실행 대상 ID 조회
 * 2. 짧은 선점 트랜잭션 커밋
 * 3. 원본 업무 재검증 및 발송 트랜잭션 커밋
 * 4. 실패 시 별도 트랜잭션에서 재시도 상태 기록
 * 5. 커밋된 알림의 실시간 이벤트만 발행
 *
 * Redis 이벤트 발행 실패는 DB 발송 실패와 구분합니다.
 */
export async function runNotificationJobBatch(
    shouldStop: () => boolean = () => false
) {

    const jobIds = await getDueNotificationJobIds(prisma);

    const summary = {
        selected: jobIds.length,
        claimed: 0,
        sent: 0,
        cancelled: 0,
        skipped: 0,
        errors: 0,
    };

    const notifications: CreatedNotificationResult[] = [];

    for (const jobId of new Set(jobIds)) {

        if (shouldStop()) {
            break;
        }

        let claim: ClaimedNotificationJob | null = null;

        try {
            // 선점 작업에는 업무 원본 행 잠금이나 Redis 호출을 포함하지 않습니다.
            claim = await prisma.$transaction(
                (tx) => claimNotificationJobInTransaction(
                    tx,
                    jobId
                ),
                {
                    isolationLevel: "ReadCommitted",
                }
            );

            if (!claim) {
                summary.skipped++;
                continue;
            }

            summary.claimed++;

            const result = await dispatchNotificationJob(claim);

            switch (result.status) {
                case "SENT":
                    // 커밋된 결과만 실시간 이벤트 대기 목록에 포함합니다.
                    notifications.push(result.notification);
                    summary.sent++;
                    break;
                case "CANCELLED":
                    summary.cancelled++;
                    break;
                case "SKIPPED":
                    summary.skipped++;
                    break;
            }

        } catch (error) {
            summary.errors++;

            logger.error("예약 알림 작업 처리 실패", error, { module: "NOTIFICATION_JOBS", notificationJobId: jobId });

            if (!claim) {
                // 선점 자체가 실패했으면 다음 조회에서 다시 시도합니다.
                continue;
            }

            const failedClaim = claim;

            try {
                /**
                 * 업무 저장 실패로 트랜잭션이 롤백된 후 실패 상태를 기록합니다.
                 * 이미 커밋되었거나 토큰이 변경되었다면 조건에 맞지 않아 변경하지 않습니다.
                 */
                await prisma.$transaction(
                    (tx) => failNotificationJobInTransaction(
                        tx,
                        failedClaim,
                        "예약 알림 업무 처리에 실패했습니다."
                    ),
                    {
                        isolationLevel: "ReadCommitted",
                    }
                );

            } catch (error) {
                // 실패 기록마저 실패해도 선점 만료 후 다른 실행이 회수합니다.
                logger.error("예약 알림 작업 재시도 상태 기록 실패", error, { module: "NOTIFICATION_JOBS", notificationJobId: jobId });
            }
        }
    }

    /**
     * 발송 트랜잭션이 완료된 후 Redis/SSE 이벤트 요청
     *
     * 이벤트 호출을 병렬 실행하여 Redis 장애 시 연결 대기 시간이
     * 작업 수만큼 연속으로 누적되지 않도록 합니다.
     * 알림은 DB에 저장되어 있으므로 이벤트 오류를 재발송 사유로 사용하지 않습니다.
     */
    await Promise.allSettled(
        notifications.map((notification) =>
            publishCreatedNotification(notification)
        )
    );

    return summary;
}
