import assert from "node:assert/strict";

import {
    randomUUID,
} from "node:crypto";

import {
    prisma,
} from "../src/lib/database/prisma";

import {
    NOTIFICATION_JOB_TYPES,
    NOTIFICATION_JOB_STATUSES as STATUS,
    NOTIFICATION_JOB_SETTINGS as SETTINGS,
} from "../src/features/notification-jobs/policy";

import {
    NOTIFICATION_SOURCE_TYPES,
    NOTIFICATION_TYPES,
} from "../src/features/notifications/policy";

import {
    scheduleNotificationJobInTransaction,
    cancelNotificationJobsInTransaction,
    claimNotificationJobInTransaction,
    completeNotificationJobInTransaction,
    failNotificationJobInTransaction,
} from "../src/features/notification-jobs/service";

/**
 * 개발 DB에서 예약 작업 상태 전이 및 알림 저장 연동을 검증합니다.
 *
 * 임의의 테스트 업무 키를 사용하며, 기존 일정과 작업을 변경하지 않습니다.
 * 모든 테스트는 하나의 트랜잭션으로 실행하고 마지막에 롤백합니다.
 * Redis 이벤트는 발행하지 않으며 AUTO_INCREMENT 번호는 소모될 수 있습니다.
 *
 * 실제 여러 DB 연결 간 동시 선점 검증은 별도의 통합 테스트에서 진행합니다.
 */
async function main(): Promise<void> {

    const user = await prisma.users.findFirst({
        where: {
            is_active: true,
        },
        select: {
            user_id: true,
        },
    });

    if (!user) {
        throw new Error("테스트에 사용할 활성 사용자가 없습니다.");
    }

    const now = new Date(
        Math.floor(Date.now() / 1000) * 1000
    );

    const input = {
        sourceType: NOTIFICATION_SOURCE_TYPES.SCHEDULE,
        sourceId: 2147483647,
        jobType: NOTIFICATION_JOB_TYPES.SCHEDULE_REMINDER,
        jobKey: "TEST-" + randomUUID(),
        scheduledDt: now,
        expireDt: new Date(now.getTime() + 3_600_000),
    };

    const rollback = new Error("NOTIFICATION_JOB_TEST_ROLLBACK");
    const jobIds: number[] = [];
    const notificationIds: number[] = [];

    await assert.rejects(
        prisma.$transaction(async (tx) => {

            // 같은 업무 및 키를 등록하더라도 한 작업만 유지합니다.
            const id = await scheduleNotificationJobInTransaction(tx, input);
            jobIds.push(id);

            assert.equal(
                await scheduleNotificationJobInTransaction(tx, input),
                id
            );

            const claim = await claimNotificationJobInTransaction(tx, id, now);
            assert.ok(claim);
            assert.equal(
                await claimNotificationJobInTransaction(tx, id, now),
                null
            );

            // 발송 처리 시 알림 원본/수신자 저장과 SENT 전환을 함께 수행
            const notification = {
                notificationType: NOTIFICATION_TYPES.SCHEDULE_REMINDER,
                title: "예약 알림 테스트",
                message: "롤백 대상 테스트 알림",
                sourceType: input.sourceType,
                sourceId: input.sourceId,
                userIds: [user.user_id],
            };

            const result = await completeNotificationJobInTransaction(
                tx,
                claim,
                notification,
                now
            );
            assert.ok(result);
            notificationIds.push(result.notificationId);

            assert.equal(
                await completeNotificationJobInTransaction(tx, claim, notification, now),
                null
            );

            // 발송 완료 후 동일 키를 변경 요청해도 SENT 상태가 유지됩니다.
            await scheduleNotificationJobInTransaction(tx, {
                ...input,
                replaceExisting: true,
            });

            const sent = await tx.notification_jobs.findUniqueOrThrow({
                where: {
                    notification_job_id: id,
                },
            });
            assert.equal(sent.job_status, STATUS.SENT);
            assert.equal(sent.notification_id, result.notificationId);

            // 선점 만료 후 재선점하면 기존 실행 토큰은 사용할 수 없습니다.
            const recoveryInput = {
                ...input,
                jobKey: input.jobKey + "-RECOVERY",
            };
            const recoveryId = await scheduleNotificationJobInTransaction(tx, recoveryInput);
            jobIds.push(recoveryId);

            const oldClaim = await claimNotificationJobInTransaction(tx, recoveryId, now);
            assert.ok(oldClaim);

            const later = new Date(now.getTime() + SETTINGS.CLAIM_DURATION_MS);
            const newClaim = await claimNotificationJobInTransaction(tx, recoveryId, later);
            assert.ok(newClaim);
            assert.notEqual(oldClaim.claimToken, newClaim.claimToken);
            assert.equal(newClaim.failureCount, 1);
            assert.equal(
                await completeNotificationJobInTransaction(tx, oldClaim, notification, later),
                null
            );

            // 원본 업무 변경 시 선점된 미발송 작업을 취소합니다.
            assert.equal(
                await cancelNotificationJobsInTransaction(tx, recoveryInput),
                1
            );
            assert.equal(
                await completeNotificationJobInTransaction(tx, newClaim, notification, later),
                null
            );

            // 알림 설정을 다시 활성화하면 동일 키의 미발송 작업만 재등록합니다.
            assert.equal(
                await scheduleNotificationJobInTransaction(tx, {
                    ...recoveryInput,
                    scheduledDt: later,
                    replaceExisting: true,
                }),
                recoveryId
            );

            const replaced = await claimNotificationJobInTransaction(
                tx,
                recoveryId,
                later
            );
            assert.ok(replaced);
            assert.equal(replaced.failureCount, 0);
            assert.equal(
                await completeNotificationJobInTransaction(tx, newClaim, notification, later),
                null
            );
            await cancelNotificationJobsInTransaction(tx, recoveryInput);

            // 별도 작업으로 실패 후 재시도와 최대 실패 횟수를 검증합니다.
            const retryId = await scheduleNotificationJobInTransaction(tx, {
                ...input,
                jobKey: input.jobKey + "-RETRY",
            });
            jobIds.push(retryId);

            let attemptTime = now;

            for (let attempt = 1; attempt <= SETTINGS.MAX_FAILURE_COUNT; attempt++) {
                const retryClaim = await claimNotificationJobInTransaction(tx, retryId, attemptTime);
                assert.ok(retryClaim);

                assert.equal(
                    await failNotificationJobInTransaction(
                        tx,
                        retryClaim,
                        "테스트 오류",
                        attemptTime
                    ),
                    true
                );

                const row = await tx.notification_jobs.findUniqueOrThrow({
                    where: {
                        notification_job_id: retryId,
                    },
                });

                assert.equal(row.failure_count, attempt);
                assert.equal(
                    row.job_status,
                    attempt === SETTINGS.MAX_FAILURE_COUNT
                        ? STATUS.FAILED
                        : STATUS.PENDING
                );

                attemptTime = row.next_attempt_dt;
            }

            // 만료된 작업은 선점하지 않고 취소 상태로 전환합니다.
            const expiredId = await scheduleNotificationJobInTransaction(tx, {
                ...input,
                jobKey: input.jobKey + "-EXPIRED",
                expireDt: new Date(now.getTime() + 1_000),
            });
            jobIds.push(expiredId);
            assert.equal(
                await claimNotificationJobInTransaction(
                    tx,
                    expiredId,
                    new Date(now.getTime() + 1_000)
                ),
                null
            );
            const expired = await tx.notification_jobs.findUniqueOrThrow({
                where: {
                    notification_job_id: expiredId,
                },
            });
            assert.equal(expired.job_status, STATUS.CANCELLED);

            throw rollback;
        }, {
            timeout: 30_000,
        }),
        (error: unknown) => error === rollback
    );

    // 예약 작업, 알림 및 수신자 데이터 모두 롤백되었는지 확인합니다.
    assert.equal(jobIds.length, 4);
    assert.equal(notificationIds.length, 1);

    const [jobs, notifications, recipients] = await Promise.all([
        prisma.notification_jobs.count({
            where: {
                notification_job_id: { in: jobIds },
            },
        }),
        prisma.notifications.count({
            where: {
                notification_id: { in: notificationIds },
            },
        }),
        prisma.notification_recipients.count({
            where: {
                notification_id: { in: notificationIds },
            },
        }),
    ]);

    assert.deepEqual(
        [jobs, notifications, recipients],
        [0, 0, 0]
    );

    console.log("[PASS] 중복 등록 및 중복 발송 차단");
    console.log("[PASS] 선점 만료 회수 및 이전 토큰 무효화");
    console.log("[PASS] 작업 취소, 실패 재시도 및 만료 처리");
    console.log("[PASS] 발송 완료 이력 보존 및 전체 롤백");
    console.log("예약 알림 작업 서비스 테스트 완료");
}

// 검증 실패 시 종료 코드를 설정하고 Prisma 연결을 해제합니다.
void main()
    .catch((error) => {
        console.error("예약 알림 작업 서비스 테스트 실패:", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
