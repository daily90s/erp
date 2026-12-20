import type {
    Prisma,
} from "@/generated/prisma/client";

import {
    getEffectivePermissions,
} from "@/features/permissions/effective/service";

import {
    createNotificationInTransaction,
    publishCreatedNotification,
} from "@/features/notifications/service";

import {
    NOTIFICATION_SOURCE_TYPES,
} from "@/features/notifications/policy";

import type {
    CreatedNotificationResult,
} from "@/features/notifications/types";

import {
    SCHEDULE_TYPES,
    type Schedule,
} from "./types";

import {
    SCHEDULE_MENU_CODE,
    SCHEDULE_PERMISSION_CODES,
} from "./schedule-policy";

import {
    buildScheduleNotificationContent,
    type ScheduleNotificationAction,
    type ScheduleNotificationInfo,
} from "./notification-utils";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 일정 알림 수신자의 업무 열람 범위
 *
 * 알림 대상은 업무 서비스가 전달한 실제 일정 작성자 또는 참석자입니다.
 * 일반 캘린더 갱신 이벤트처럼 부서 또는 전사 사용자 전체를 조회하지 않습니다.
 */
type NotificationScheduleScope = Pick<
    Schedule,
    "schedule_id" | "schedule_type" | "employee_id" | "department_id"
>;

/**
 * 현재 일정 메뉴 및 상세 기능 접근 권한 확인
 *
 * 참석자 등록 검증 및 일정 알림 수신자 조회에서 동일한 조건을 사용합니다.
 */
async function hasScheduleNotificationAccess(
    tx: Prisma.TransactionClient,
    userId: number
): Promise<boolean> {
    const permissions = await getEffectivePermissions(
        userId,
        tx
    );

    return (
        permissions.menus.includes(SCHEDULE_MENU_CODE) &&
        permissions.permissions.includes(SCHEDULE_PERMISSION_CODES.ACCESS)
    );
}

/**
 * 일정에 등록된 사원 ID를 조회 가능한 활성 사용자 ID로 변환합니다.
 *
 * 알림 전송 시점의 활성 계정, 소속 부서 및 일정 조회 권한을 검사합니다.
 * 부서 이동, 퇴직 계정 비활성화, 권한 회수 등으로 조회할 수 없는
 * 사용자에게 일정 제목 및 날짜가 노출되지 않도록 합니다.
 *
 * excludedEmployeeId는 즉시 알림에서 자기 자신에게 발송하지 않기 위해 사용합니다.
 * 예약 알림에서는 제외값을 전달하지 않아 작성자도 대상으로 포함할 수 있습니다.
 */
async function resolveScheduleNotificationRecipients(
    tx: Prisma.TransactionClient,
    schedule: NotificationScheduleScope,
    employeeIds: readonly number[],
    excludedEmployeeId?: number
): Promise<Map<number, number>> {

    const result = new Map<number, number>();

    const candidates = [...new Set(employeeIds)]
        .filter((employeeId) => employeeId !== excludedEmployeeId)
        .filter((employeeId) =>
            schedule.schedule_type !== SCHEDULE_TYPES.PERSONAL ||
            employeeId === schedule.employee_id
        );

    if (
        !candidates.length ||
        (
            schedule.schedule_type === SCHEDULE_TYPES.DEPARTMENT &&
            schedule.department_id === null
        )
    ) {
        return result;
    }

    const users = await tx.users.findMany({
        where: {
            is_active: true,
            employee_id: {
                in: candidates,
            },
            ...(schedule.schedule_type === SCHEDULE_TYPES.DEPARTMENT
                ? {
                    employees: {
                        department_id: schedule.department_id!,
                        departments: {
                            use_yn: "Y",
                        },
                    },
                }
                : {}),
        },
        select: {
            user_id: true,
            employee_id: true,
        },
    });

    // 권한 체계의 직접 부여, 상속 및 예외 권한을 그대로 적용합니다.
    for (const user of users) {
        if (await hasScheduleNotificationAccess(tx, user.user_id)) {
            result.set(
                user.employee_id,
                user.user_id
            );
        }
    }

    return result;
}

/** 등록된 참석자 사원 ID 목록을 발송용 사용자 ID로 변환합니다. */
export function getScheduleNotificationUserIds(
    recipients: ReadonlyMap<number, number>,
    employeeIds: readonly number[]
): number[] {

    return [...new Set(employeeIds.flatMap((employeeId) => {
        const userId = recipients.get(employeeId);
        return userId === undefined ? [] : [userId];
    }))];
}

/** 일정에 등록된 참석자 사원 ID만 조회합니다. */
async function getScheduleNotificationAttendeeIds(
    tx: Prisma.TransactionClient,
    scheduleId: number
): Promise<number[]> {
    const rows = await tx.schedule_attendees.findMany({
        where: {
            schedule_id: scheduleId,
        },
        select: {
            employee_id: true,
        },
    });

    return rows.map((row) => row.employee_id);
}

/**
 * 공통 알림 원본 및 수신자 등록
 *
 * 수신자는 업무 권한 검증을 마친 사용자 계정 ID입니다.
 * 일정 변경과 동일 DB 트랜잭션에 저장하고 수신자가 없으면 알림을 생성하지 않습니다.
 * 이벤트는 호출자의 전체 트랜잭션 커밋 이후에만 발행합니다.
 */
async function createScheduleNotificationInTransaction(
    tx: Prisma.TransactionClient,
    action: ScheduleNotificationAction,
    schedule: ScheduleNotificationInfo,
    scope: "SINGLE" | "SERIES" | "OCCURRENCE",
    userIds: readonly number[],
    actorEmployeeId: number
): Promise<CreatedNotificationResult | null> {

    if (!userIds.length) {
        return null;
    }

    const content = buildScheduleNotificationContent(
        action,
        schedule,
        scope
    );

    return createNotificationInTransaction(tx, {
        ...content,
        sourceType: NOTIFICATION_SOURCE_TYPES.SCHEDULE,
        sourceId: schedule.schedule_id,
        userIds,
        actorEmployeeId,
    });
}

/**
 * 트랜잭션 커밋 이후 즉시 알림 이벤트 발행
 *
 * 변경된 다양한 알림을 병렬로 요청하여 Redis 장애 발생 시
 * 각각의 연결 대기 시간이 연속으로 누적되지 않도록 합니다.
 */
async function publishScheduleNotifications(
    results: readonly (CreatedNotificationResult | null)[]
): Promise<void> {

    await Promise.all(
        results.flatMap((result) =>
            result === null
                ? []
                : [publishCreatedNotification(result)]
        )
    );
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedHasScheduleNotificationAccess = withServiceLogging(
    "SCHEDULES",
    "hasScheduleNotificationAccess",
    hasScheduleNotificationAccess
);
export { tracedHasScheduleNotificationAccess as hasScheduleNotificationAccess };

const tracedResolveScheduleNotificationRecipients = withServiceLogging(
    "SCHEDULES",
    "resolveScheduleNotificationRecipients",
    resolveScheduleNotificationRecipients
);
export { tracedResolveScheduleNotificationRecipients as resolveScheduleNotificationRecipients };

const tracedGetScheduleNotificationAttendeeIds = withServiceLogging(
    "SCHEDULES",
    "getScheduleNotificationAttendeeIds",
    getScheduleNotificationAttendeeIds
);
export { tracedGetScheduleNotificationAttendeeIds as getScheduleNotificationAttendeeIds };

const tracedCreateScheduleNotificationInTransaction = withServiceLogging(
    "SCHEDULES",
    "createScheduleNotificationInTransaction",
    createScheduleNotificationInTransaction
);
export { tracedCreateScheduleNotificationInTransaction as createScheduleNotificationInTransaction };

const tracedPublishScheduleNotifications = withServiceLogging(
    "SCHEDULES",
    "publishScheduleNotifications",
    publishScheduleNotifications
);
export { tracedPublishScheduleNotifications as publishScheduleNotifications };
