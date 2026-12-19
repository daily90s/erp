import {
    isBuiltinCode,
} from "../common-codes/policy";
import {
    NOTIFICATION_SETTINGS as SETTINGS,
    NOTIFICATION_TYPES,
    NOTIFICATION_SOURCE_TYPES,
    isNotificationId,
    isNotificationTargetPath,
} from "./policy";

import type {
    CreateNotificationInput,
    NotificationReadInput,
} from "./types";

/** 잘못된 알림 요청을 의미하는 서비스 오류 */
export class NotificationError extends Error {
    constructor(public readonly status: number, message: string) {
        super(message);
        this.name = "NotificationError";
    }
}

/** 내부 업무 코드 정규화 및 허용 길이 검증 */
function normalizeCode(value: unknown): string {
    if (typeof value !== "string" ||
        value.length > SETTINGS.MAX_CODE_LENGTH ||
        !/^[A-Z][A-Z0-9_]*$/.test(value)) {
        throw new NotificationError(400, "유효하지 않은 알림 구분입니다.");
    }
    return value;
}

/** 서버 내부 알림 등록 데이터 검증 */
export function normalizeNotificationInput(input: CreateNotificationInput) {
    // 업무 로직에 정의되지 않은 유형은 DB 조회 전 거절한다.
    if (
        !isBuiltinCode("NOTIFICATION_TYPE", input.notificationType)
    ) {
        throw new NotificationError(
            400,
            "정의되지 않은 알림 유형입니다."
        );
    }
    const title = typeof input.title === "string" ? input.title.trim() : "";
    const message = typeof input.message === "string" ? input.message.trim() : "";

    if (!title || title.length > SETTINGS.MAX_TITLE_LENGTH ||
        !message || message.length > SETTINGS.MAX_MESSAGE_LENGTH) {
        throw new NotificationError(400, "알림 제목 또는 본문이 유효하지 않습니다.");
    }

    if (!Array.isArray(input.userIds) || !input.userIds.length ||
        input.userIds.length > SETTINGS.MAX_RECIPIENTS ||
        !input.userIds.every(isNotificationId)) {
        throw new NotificationError(400, "알림 수신자가 유효하지 않습니다.");
    }

    const sourceType = input.sourceType == null ? null : normalizeCode(input.sourceType);
    const sourceId = input.sourceId ?? null;
    if ((sourceType === null) !== (sourceId === null) ||
        (sourceId !== null && !isNotificationId(sourceId))) {
        throw new NotificationError(400, "관련 업무 정보가 유효하지 않습니다.");
    }

    /**
     * 알림 원본 업무 코드 검증
     *
     * 원본 업무가 지정되었다면 내장 공통코드에 등록된
     * 업무 구분만 허용합니다.
     */
    if (
        sourceType !== null &&
        !isBuiltinCode("NOTIFICATION_SOURCE_TYPE", sourceType)
    ) {
        throw new NotificationError(
            400,
            "정의되지 않은 알림 원본 업무 구분입니다."
        );
    }

    /**
     * 일정 알림은 반드시 원본 일정과 연결되어야 합니다.
     * 일정 삭제 알림도 삭제된 일정의 식별값을 보관합니다.
     */
    if (
        (
            input.notificationType === NOTIFICATION_TYPES.SCHEDULE_INVITATION ||
            input.notificationType === NOTIFICATION_TYPES.SCHEDULE_UPDATED ||
            input.notificationType === NOTIFICATION_TYPES.SCHEDULE_DELETED ||
            input.notificationType === NOTIFICATION_TYPES.SCHEDULE_REMINDER
        ) &&
        sourceType !== NOTIFICATION_SOURCE_TYPES.SCHEDULE
    ) {
        throw new NotificationError(
            400,
            "일정 알림의 원본 일정 정보가 필요합니다."
        );
    }

    const targetPath = input.targetPath ?? null;
    if (targetPath !== null && !isNotificationTargetPath(targetPath)) {
        throw new NotificationError(400, "유효하지 않은 업무 이동 경로입니다.");
    }

    const actorEmployeeId = input.actorEmployeeId ?? null;
    if (actorEmployeeId !== null && !isNotificationId(actorEmployeeId)) {
        throw new NotificationError(400, "알림 처리 사원 정보가 유효하지 않습니다.");
    }

    return {
        notificationType: normalizeCode(input.notificationType),
        title, message, sourceType, sourceId, targetPath, actorEmployeeId,
        userIds: [...new Set(input.userIds)],
    };
}

/** 조회 쿼리 검증: ID 기반 페이지네이션, 최대 페이지 크기 적용 */
export function validateNotificationQuery(params: URLSearchParams) {
    const cursor = params.get("cursor");
    const limit = params.get("limit");
    const cursorId = cursor === null ? null : Number(cursor);
    const pageSize = limit === null ? SETTINGS.PAGE_SIZE : Number(limit);

    if ((cursor !== null && (!/^\d+$/.test(cursor) || !isNotificationId(cursorId))) ||
        (limit !== null && !/^\d+$/.test(limit)) ||
        !Number.isInteger(pageSize) || pageSize < 1 || pageSize > SETTINGS.MAX_PAGE_SIZE) {
        throw new NotificationError(400, "알림 조회 조건이 유효하지 않습니다.");
    }
    return { cursor: cursorId, limit: pageSize };
}

/** 읽음 요청 본문 검사: 클라이언트에서 사용자/사원 ID를 받지 않는다. */
export function validateNotificationReadInput(value: unknown): NotificationReadInput {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new NotificationError(400, "알림 읽음 요청이 유효하지 않습니다.");
    }
    if ("action" in value && value.action === "ALL" && Object.keys(value).length === 1) {
        return { action: "ALL" };
    }
    if ("action" in value && value.action === "ONE" &&
        "notificationId" in value && isNotificationId(value.notificationId) &&
        Object.keys(value).length === 2) {
        return { action: "ONE", notificationId: value.notificationId };
    }
    throw new NotificationError(400, "알림 읽음 요청이 유효하지 않습니다.");
}
