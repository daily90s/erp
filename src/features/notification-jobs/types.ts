import type {
    CreatedNotificationResult,
} from "@/features/notifications/types";

import type {
    Prisma,
} from "@/generated/prisma/client";

import type {
    NOTIFICATION_JOB_TYPES,
    NOTIFICATION_JOB_STATUSES,
} from "./policy";

import type {
    NOTIFICATION_SOURCE_TYPES,
} from "@/features/notifications/policy";

/**
 * 업무별 예약 알림 식별값
 *
 * sourceId는 업무 원본 식별값이며 사용자 ID가 아닙니다.
 */
export interface NotificationJobSource {
    sourceType: typeof NOTIFICATION_SOURCE_TYPES[keyof typeof NOTIFICATION_SOURCE_TYPES];
    sourceId: number;
    jobType: typeof NOTIFICATION_JOB_TYPES[keyof typeof NOTIFICATION_JOB_TYPES];
}

/**
 * 예약 알림 작업 등록 요청
 *
 * jobKey는 같은 업무 내에서 작업을 식별하는 불변 키입니다.
 * replaceExisting은 업무 설정이 실제로 변경되었을 때만 사용합니다.
 * 이미 발송된 작업은 이 옵션을 사용하더라도 재등록하지 않습니다.
 */
export interface ScheduleNotificationJobInput extends NotificationJobSource {
    jobKey: string;
    payload?: Prisma.InputJsonObject | null;
    scheduledDt: Date;
    expireDt?: Date | null;
    actorEmployeeId?: number | null;
    replaceExisting?: boolean;
}

/**
 * 예약 알림 작업 취소 요청
 *
 * jobKey를 생략하면 해당 업무 및 작업 유형의 모든 미발송 작업을 취소합니다.
 */
export interface CancelNotificationJobsInput extends NotificationJobSource {
    jobKey?: string;
    actorEmployeeId?: number | null;
}

/**
 * 실행 권한을 선점한 작업
 *
 * 작업 실행기는 이 토큰으로 완료, 취소, 실패 처리를 요청합니다.
 * 선점 토큰이 변경되거나 만료되면 이전 실행기는 상태를 변경할 수 없습니다.
 */
export interface ClaimedNotificationJob extends NotificationJobSource {
    notificationJobId: number;
    jobKey: string;
    payload: Prisma.JsonValue | null;
    scheduledDt: Date;
    expireDt: Date | null;
    failureCount: number;
    claimToken: string;
    claimExpireDt: Date;
}

export type NotificationJobStatus =
    typeof NOTIFICATION_JOB_STATUSES[keyof typeof NOTIFICATION_JOB_STATUSES];

/**
 * 예약 작업 업무 처리 결과
 *
 * SENT는 공통 알림이 DB에 저장된 상태이며,
 * Redis/SSE 이벤트 수신 여부와는 별개입니다.
 */
export type NotificationJobDispatchResult =
    | {
        status: "SENT";
        notification: CreatedNotificationResult;
    }
    | {
        status: "CANCELLED" | "SKIPPED";
    };
