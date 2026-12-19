import {
    setTimeout as sleep,
} from "node:timers/promises";

import {
    prisma,
} from "../src/lib/database/prisma";

import {
    runNotificationJobBatch,
} from "../src/features/notification-jobs/worker";

import {
    NOTIFICATION_WORKER_SETTINGS as SETTINGS,
} from "../src/features/notification-jobs/policy";

import {
    refillRecurringScheduleReminderPage,
} from "../src/features/schedules/reminder-refill-service";

/**
 * ERP 공통 예약 알림 독립 실행기
 *
 * Next.js 요청 처리 프로세스와 분리되어 실행합니다.
 * 실행 중인 작업이 완료된 다음 주기를 시작하므로 자체 중첩을 방지합니다.
 *
 * npm run worker:notifications
 * npm run worker:notifications -- --once
 *
 * --once는 현재 실행 가능한 한 배치와 반복 보충 한 페이지만 처리합니다.
 */
const controller = new AbortController();

function requestStop() {
    if (!controller.signal.aborted) {
        console.info("[Notification Worker] 종료 요청, 진행 중인 작업을 정리합니다.");
        controller.abort();
    }
}

process.once("SIGINT", requestStop);
process.once("SIGTERM", requestStop);

/** 중단 여부를 실행기 내부 작업에서도 확인합니다. */
const shouldStop = () => controller.signal.aborted;

/**
 * 실행 주기 관리
 *
 * 실행 가능 작업은 10초 주기로 조회합니다.
 * 반복 일정 보충은 시작 시부터 작은 페이지 단위로 수행하고,
 * 전체 보충이 끝나면 30분 후 다시 시작합니다.
 */
async function main(): Promise<void> {

    const args = process.argv.slice(2);

    if (args.some((arg) => arg !== "--once")) {
        throw new Error("지원하는 실행 옵션은 --once입니다.");
    }

    const once = args.includes("--once");

    let refillCursor = 0;
    let nextRefillAt = 0;

    console.info(
        `[Notification Worker] 시작 (조회 주기: ${SETTINGS.POLL_INTERVAL_MS / 1000}초)`
    );

    while (!shouldStop()) {

        try {
            const summary = await runNotificationJobBatch(shouldStop);

            // 조회 대상이 없는 유휴 주기에는 로그를 반복 출력하지 않습니다.
            if (summary.selected > 0 || once) {
                console.info(
                    "[Notification Worker] 예약 작업 처리:",
                    summary
                );
            }

            if (once && summary.errors > 0) {
                process.exitCode = 1;
            }
        } catch {
            console.error("[Notification Worker] 발송 대상 조회 실패");

            if (once) {
                process.exitCode = 1;
            }
        }

        if (!shouldStop() && Date.now() >= nextRefillAt) {

            try {
                const page = await refillRecurringScheduleReminderPage(
                    refillCursor,
                    shouldStop
                );

                if (page.processed > 0 || page.errors > 0 || once) {
                    console.info(
                        "[Notification Worker] 반복 예약 보충:",
                        page
                    );
                }

                if (page.done) {
                    refillCursor = 0;
                    nextRefillAt = Date.now() + SETTINGS.REFILL_INTERVAL_MS;
                } else {
                    refillCursor = page.nextCursor;
                }

                if (once && page.errors > 0) {
                    process.exitCode = 1;
                }

            } catch {
                // 페이지 조회 실패 시 커서를 유지하고 다음 주기에 재시도합니다.
                console.error("[Notification Worker] 반복 예약 보충 조회 실패");

                if (once) {
                    process.exitCode = 1;
                }
            }
        }

        if (once || shouldStop()) {
            break;
        }

        try {
            await sleep(
                SETTINGS.POLL_INTERVAL_MS,
                undefined,
                {
                    signal: controller.signal,
                }
            );
        } catch (error) {
            if (!shouldStop()) {
                throw error;
            }
        }
    }
}

// 독립 실행 프로세스에서만 종료하며 Next.js 서버에는 영향을 주지 않습니다.
void main()
    .catch(() => {
        console.error("[Notification Worker] 실행 중 치명적인 오류가 발생했습니다.");
        process.exitCode = 1;
    })
    .finally(async () => {
        try {
            await prisma.$disconnect();
        } catch {
            console.error("[Notification Worker] DB 연결 종료 실패");
            process.exitCode = 1;
        }

        console.info("[Notification Worker] 종료 완료");

        // 이전 Redis 연결의 재연결 타이머가 프로세스 종료를 지연시키지 않도록 합니다.
        process.exit(process.exitCode ?? 0);
    });
