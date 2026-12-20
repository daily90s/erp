import type {
    Prisma,
} from "@/generated/prisma/client";

import {
    lockAdminRole,
} from "@/lib/database/db-lock";

import {
    cancelClaimedNotificationJobInTransaction,
    completeNotificationJobInTransaction,
} from "@/features/notification-jobs/service";

import type {
    ClaimedNotificationJob,
    NotificationJobDispatchResult,
} from "@/features/notification-jobs/types";

import {
    isValidScheduleType,
} from "./validation";

import {
    SCHEDULE_RECURRENCE_EXCEPTION_TYPES,
} from "./types";

import {
    getScheduleRecurrence,
} from "./recurrence-service";

import {
    isScheduleOccurrenceStart,
} from "./recurrence-utils";

import {
    lockScheduleForReminder,
    getScheduleReminderMinutes,
} from "./reminder-service";

import {
    getScheduleNotificationAttendeeIds,
    resolveScheduleNotificationRecipients,
    getScheduleNotificationUserIds,
} from "./notification-service";

import {
    readScheduleReminderPayload,
    isCurrentScheduleReminderJob,
    buildScheduleReminderNotification,
} from "./reminder-dispatch-utils";

import type {
    ScheduleNotificationInfo,
} from "./notification-utils";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 현재 선점 권한으로 취소 처리
 *
 * 이미 다른 실행기나 업무 변경이 상태를 변경했다면 건너뜁니다.
 */
async function cancelDispatch(
    tx: Prisma.TransactionClient,
    claim: ClaimedNotificationJob
): Promise<NotificationJobDispatchResult> {

    const cancelled = await cancelClaimedNotificationJobInTransaction(
        tx,
        claim
    );

    return {
        status: cancelled ? "CANCELLED" : "SKIPPED",
    };
}

/**
 * 예약 알림 실행기의 현재 반복 회차 조회
 *
 * 이동/취소된 회차의 예외를 실제 DB에서 다시 확인합니다.
 * 원본 반복 규칙에 존재하지 않는 회차는 발송할 수 없습니다.
 */
async function getReminderOccurrence(
    tx: Prisma.TransactionClient,
    schedule: ScheduleNotificationInfo,
    originalStartDt: string | null
): Promise<ScheduleNotificationInfo | null> {

    const recurrence = await getScheduleRecurrence(
        tx,
        schedule.schedule_id,
        new Date(schedule.start_dt)
    );

    if (!recurrence) {
        return originalStartDt === null
            ? schedule
            : null;
    }

    if (
        originalStartDt === null ||
        !isScheduleOccurrenceStart(
            schedule,
            recurrence,
            originalStartDt
        )
    ) {
        return null;
    }

    const exception = await tx.schedule_recurrence_exceptions.findUnique({
        where: {
            schedule_id_original_start_dt: {
                schedule_id: schedule.schedule_id,
                original_start_dt: new Date(originalStartDt),
            },
        },
        select: {
            exception_type: true,
            override_title: true,
            override_start_dt: true,
            override_end_dt: true,
            override_is_all_day: true,
        },
    });

    if (exception) {
        if (
            exception.exception_type !== SCHEDULE_RECURRENCE_EXCEPTION_TYPES.MODIFIED ||
            exception.override_title === null ||
            exception.override_start_dt === null ||
            exception.override_end_dt === null ||
            exception.override_is_all_day === null ||
            exception.override_end_dt <= exception.override_start_dt
        ) {
            return null;
        }

        return {
            schedule_id: schedule.schedule_id,
            schedule_title: exception.override_title,
            start_dt: exception.override_start_dt.toISOString(),
            end_dt: exception.override_end_dt.toISOString(),
            is_all_day: exception.override_is_all_day,
        };
    }

    // 일반 반복 회차는 원본 일정의 지속 시간을 유지합니다.
    const start = new Date(originalStartDt);
    const duration = new Date(schedule.end_dt).getTime() -
        new Date(schedule.start_dt).getTime();

    return {
        ...schedule,
        start_dt: start.toISOString(),
        end_dt: new Date(start.getTime() + duration).toISOString(),
    };
}

/**
 * 선점된 일정 시작 알림의 실제 업무 실행
 *
 * 잠금 순서는 기존 일정 변경과 동일하게 관리자 권한 행,
 * 원본 일정 행, 예약 작업 행 순서로 유지합니다.
 *
 * 최신 일정/회차/알림 설정 및 수신 권한을 확인한 뒤
 * 알림 원본, 수신자, 작업 발송 완료 상태를 함께 커밋합니다.
 *
 * Redis 이벤트는 이 함수에서 발행하지 않습니다.
 */
async function dispatchScheduleReminderInTransaction(
    tx: Prisma.TransactionClient,
    claim: ClaimedNotificationJob
): Promise<NotificationJobDispatchResult> {

    // 권한 변경 및 일정 수정/삭제 작업과 일관된 잠금 순서를 사용합니다.
    await lockAdminRole(tx);

    if (!await lockScheduleForReminder(tx, claim.sourceId)) {
        return cancelDispatch(tx, claim);
    }

    const row = await tx.schedules.findUnique({
        where: {
            schedule_id: claim.sourceId,
        },
    });

    if (!row || !isValidScheduleType(row.schedule_type)) {
        return cancelDispatch(tx, claim);
    }

    const minutes = await getScheduleReminderMinutes(
        tx,
        row.schedule_id
    );

    const payload = readScheduleReminderPayload(claim.payload);

    // 알림 설정이 해제되었거나 예약 작업 데이터가 유효하지 않은 경우
    if (minutes === null || !payload || payload.minutes !== minutes) {
        return cancelDispatch(tx, claim);
    }

    const schedule = {
        schedule_id: row.schedule_id,
        schedule_type: row.schedule_type,
        employee_id: row.employee_id,
        department_id: row.department_id,
        schedule_title: row.schedule_title,
        start_dt: row.start_dt.toISOString(),
        end_dt: row.end_dt.toISOString(),
        is_all_day: row.is_all_day,
    };

    const occurrence = await getReminderOccurrence(
        tx,
        schedule,
        payload.originalStartDt
    );

    if (
        !occurrence ||
        !isCurrentScheduleReminderJob(
            claim,
            schedule.start_dt,
            payload.originalStartDt,
            occurrence.start_dt,
            minutes,
            new Date()
        )
    ) {
        return cancelDispatch(tx, claim);
    }

    /**
     * 예약 알림은 작성자 및 현재 등록된 참석자에게 전달합니다.
     *
     * 일정 구분에 따라 전체 부서/전사 사용자로 확장하지 않습니다.
     * 기존 즉시 알림과 달리 작성자 자신도 포함하며 중복을 제거합니다.
     * 수신 가능 여부는 현재 메뉴/상세 권한과 소속 부서로 다시 검증합니다.
     */
    const employeeIds = [
        schedule.employee_id,
        ...await getScheduleNotificationAttendeeIds(tx, schedule.schedule_id),
    ];

    const recipients = await resolveScheduleNotificationRecipients(
        tx,
        schedule,
        employeeIds
    );

    const userIds = getScheduleNotificationUserIds(
        recipients,
        employeeIds
    );

    if (!userIds.length) {
        return cancelDispatch(tx, claim);
    }

    // 권한 조회 도중 만료된 알림도 발송하지 않습니다.
    const now = new Date();

    if (claim.expireDt !== null && claim.expireDt <= now) {
        return cancelDispatch(tx, claim);
    }

    const result = await completeNotificationJobInTransaction(
        tx,
        claim,
        buildScheduleReminderNotification(
            occurrence,
            payload.originalStartDt,
            minutes,
            userIds,
            now
        ),
        now
    );

    if (!result) {
        // 다른 실행기 또는 업무 변경으로 기존 토큰이 무효화된 경우
        return { status: "SKIPPED" };
    }

    return {
        status: "SENT",
        notification: result,
    };
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedDispatchScheduleReminderInTransaction = withServiceLogging(
    "SCHEDULES",
    "dispatchScheduleReminderInTransaction",
    dispatchScheduleReminderInTransaction
);
export { tracedDispatchScheduleReminderInTransaction as dispatchScheduleReminderInTransaction };
