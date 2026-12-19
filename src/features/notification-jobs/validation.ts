import {
    isBuiltinCode,
} from "@/features/common-codes/policy";

import {
    isNotificationId,
    NOTIFICATION_SOURCE_TYPES,
} from "@/features/notifications/policy";

import {
    NOTIFICATION_JOB_TYPES,
    NOTIFICATION_JOB_SETTINGS as SETTINGS,
    NOTIFICATION_JOB_STATUSES,
} from "./policy";

import type {
    CancelNotificationJobsInput,
    NotificationJobSource,
    ScheduleNotificationJobInput,
} from "./types";

/**
 * 예약 작업 입력 오류
 *
 * 서버 내부 예약 작업 호출부에서 입력 정책을 위반했을 때 발생합니다.
 */
export class NotificationJobError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "NotificationJobError";
    }
}

/**
 * DATETIME(0) 저장 정밀도와 동일한 초 단위 시각 변환
 *
 * 밀리초를 제거하여 DB에 저장된 예약 시각과 실행 비교 기준을 일치시킵니다.
 */
export function toJobDate(value: Date): Date {
    if (
        !(value instanceof Date) ||
        !Number.isFinite(value.getTime()) ||
        value.getUTCFullYear() < 1000 ||
        value.getUTCFullYear() > 9999
    ) {
        throw new NotificationJobError("유효하지 않은 예약 작업 시각입니다.");
    }

    return new Date(
        Math.floor(value.getTime() / 1000) * 1000
    );
}

/**
 * 원본 업무 및 작업 유형 검증
 *
 * 공통코드에 정의되고 실제 실행기가 지원하는 조합만 허용합니다.
 * 새로운 업무 유형은 공통코드와 실행 로직을 함께 추가해야 합니다.
 */
export function validateJobSource(input: NotificationJobSource): void {
    if (
        !isNotificationId(input.sourceId) ||
        !isBuiltinCode("NOTIFICATION_SOURCE_TYPE", input.sourceType) ||
        !isBuiltinCode("NOTIFICATION_JOB_TYPE", input.jobType) ||
        !(
            input.sourceType === NOTIFICATION_SOURCE_TYPES.SCHEDULE &&
            input.jobType === NOTIFICATION_JOB_TYPES.SCHEDULE_REMINDER
        )
    ) {
        throw new NotificationJobError("유효하지 않은 예약 알림 업무 구분입니다.");
    }
}

/**
 * 업무 내 작업 식별값 검증
 *
 * SQL 컬럼 길이 제한을 적용하고 공백 및 임의 제어 문자를 거부합니다.
 * 동일 업무에서는 일관된 대소문자 규칙으로 키를 생성해야 합니다.
 */
function validateJobKey(value: string): void {
    if (
        typeof value !== "string" ||
        value.length > SETTINGS.MAX_KEY_LENGTH ||
        !/^[A-Za-z0-9._:+-]+$/.test(value)
    ) {
        throw new NotificationJobError("유효하지 않은 예약 작업 식별값입니다.");
    }
}

/** 감사 컬럼에 저장할 사원 ID 검증 */
function validateActor(employeeId: number | null): void {
    if (
        employeeId !== null &&
        !isNotificationId(employeeId)
    ) {
        throw new NotificationJobError("유효하지 않은 예약 작업 처리 사원입니다.");
    }
}

/**
 * 등록 입력 정규화
 *
 * 과거 예약 시각도 만료 전 재처리할 수 있으므로 허용합니다.
 * 만료 시각은 예약 시각보다 반드시 이후여야 합니다.
 */
export function normalizeNotificationJobInput(
    input: ScheduleNotificationJobInput
) {
    validateJobSource(input);
    validateJobKey(input.jobKey);

    const actorEmployeeId = input.actorEmployeeId ?? null;
    validateActor(actorEmployeeId);

    const scheduledDt = toJobDate(input.scheduledDt);
    const expireDt = input.expireDt == null
        ? null
        : toJobDate(input.expireDt);

    if (
        expireDt !== null &&
        expireDt.getTime() <= scheduledDt.getTime()
    ) {
        throw new NotificationJobError("발송 만료 시각은 예약 시각보다 이후여야 합니다.");
    }

    const payload = input.payload ?? null;

    // 업무 식별 정보만 저장하도록 JSON 객체 및 최대 크기를 제한합니다.
    if (payload !== null) {
        if (
            typeof payload !== "object" ||
            Array.isArray(payload)
        ) {
            throw new NotificationJobError("예약 작업 추가 정보는 JSON 객체여야 합니다.");
        }

        let serialized: string;

        try {
            serialized = JSON.stringify(payload);
        } catch {
            throw new NotificationJobError("유효하지 않은 예약 작업 추가 정보입니다.");
        }

        if (
            typeof serialized !== "string" ||
            Buffer.byteLength(serialized, "utf8") > SETTINGS.MAX_PAYLOAD_BYTES
        ) {
            throw new NotificationJobError("예약 작업 추가 정보가 너무 큽니다.");
        }
    }

    if (
        input.replaceExisting !== undefined &&
        typeof input.replaceExisting !== "boolean"
    ) {
        throw new NotificationJobError("유효하지 않은 예약 작업 변경 설정입니다.");
    }

    return {
        ...input,
        payload,
        scheduledDt,
        expireDt,
        actorEmployeeId,
        replaceExisting: input.replaceExisting ?? false,
    };
}

/** 예약 작업 취소 범위 검증 */
export function validateCancelNotificationJobs(
    input: CancelNotificationJobsInput
): void {
    validateJobSource(input);

    if (input.jobKey !== undefined) {
        validateJobKey(input.jobKey);
    }

    validateActor(input.actorEmployeeId ?? null);
}

/**
 * 실패 작업의 다음 상태 및 재시도 시각 계산
 *
 * 실패 한도를 초과하거나 만료되어 더 이상 발송할 수 없다면
 * 재시도하지 않고 최종 상태로 기록합니다.
 */
export function getNotificationJobFailurePlan(
    failureCount: number,
    now: Date,
    expireDt: Date | null
) {
    if (
        !Number.isInteger(failureCount) ||
        failureCount < 0 ||
        failureCount >= SETTINGS.MAX_FAILURE_COUNT
    ) {
        throw new NotificationJobError("유효하지 않은 예약 작업 실패 횟수입니다.");
    }

    const current = toJobDate(now);
    const count = failureCount + 1;
    const next = toJobDate(new Date(
        current.getTime() +
        SETTINGS.RETRY_BASE_MS * 2 ** (count - 1)
    ));

    if (count >= SETTINGS.MAX_FAILURE_COUNT) {
        return {
            status: NOTIFICATION_JOB_STATUSES.FAILED,
            failureCount: count,
            nextAttemptDt: current,
        };
    }

    if (
        expireDt !== null &&
        toJobDate(expireDt).getTime() <= next.getTime()
    ) {
        return {
            status: NOTIFICATION_JOB_STATUSES.CANCELLED,
            failureCount: count,
            nextAttemptDt: current,
        };
    }

    return {
        status: NOTIFICATION_JOB_STATUSES.PENDING,
        failureCount: count,
        nextAttemptDt: next,
    };
}
