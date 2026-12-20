import {
    areActiveBuiltinCodes,
} from "@/features/common-codes/service";

import {
    prisma,
} from "@/lib/database/prisma";

import {
    publishNotificationChangedEvent,
} from "@/lib/events/event-bus";

import type {
    Prisma,
} from "@/generated/prisma/client";

import type {
    CreateNotificationInput,
    CreatedNotificationResult,
    NotificationItem,
    NotificationList,
    NotificationReadInput,
} from "./types";

import {
    NOTIFICATION_SETTINGS,
} from "./policy";

import {
    normalizeNotificationInput,
    NotificationError,
} from "./validation";

import { withServiceLogging } from "@/lib/logging/service-logger";

/** 조회에 필요한 필드만 선택하여 사용자/감사 정보의 불필요한 노출을 막는다. */
const RECIPIENT_SELECT = {
    notification_id: true,
    read_dt: true,
    notifications: {
        select: {
            notification_type: true,
            notification_title: true,
            notification_message: true,
            source_type: true,
            source_id: true,
            target_path: true,
            create_dt: true,
        },
    },
} satisfies Prisma.notification_recipientsSelect;

type RecipientRow = Prisma.notification_recipientsGetPayload<{ select: typeof RECIPIENT_SELECT }>;

/** Prisma Date 값을 클라이언트 전송용 ISO 문자열로 변환한다. */
function toNotificationItem(row: RecipientRow): NotificationItem {
    const notification = row.notifications;
    return {
        notification_id: row.notification_id,
        ...notification,
        create_dt: notification.create_dt.toISOString(),
        read_dt: row.read_dt?.toISOString() ?? null,
    };
}

/**
 * 호출자가 시작한 DB 트랜잭션 내부에서 공통 알림을 생성합니다.
 *
 * - 별도의 트랜잭션을 시작하지 않습니다.
 * - 알림 원본과 수신자를 전달받은 트랜잭션으로 저장합니다.
 * - 예약 작업 상태 변경이나 일정 등록·수정과 함께 커밋할 수 있습니다.
 * - 저장 오류는 호출자에게 전달하여 전체 트랜잭션을 롤백합니다.
 * - Redis/SSE 이벤트는 이 함수에서 발행하지 않습니다.
 *
 * 수신 대상의 업무 권한은 호출하는 업무 서비스에서 확인해야 합니다.
 */
async function createNotificationInTransaction(
    tx: Prisma.TransactionClient,
    input: CreateNotificationInput
): Promise<CreatedNotificationResult> {

    // 알림 유형, 원본 업무 정보, 수신자 및 본문을 검증합니다.
    const values = normalizeNotificationInput(input);

    /**
     * 알림 유형 및 원본 업무 구분의 활성 상태를 일괄 검사합니다.
     *
     * 원본 업무가 없는 시스템 알림은 유형만 검사하며,
     * 공통코드에 등록된 활성 코드만 실제 저장을 허용합니다.
     */
    const codePairs: [string, string][] = [
        ["NOTIFICATION_TYPE", values.notificationType],
    ];

    if (values.sourceType !== null) {
        codePairs.push([
            "NOTIFICATION_SOURCE_TYPE",
            values.sourceType,
        ]);
    }

    if (!await areActiveBuiltinCodes(tx, codePairs)) {
        throw new NotificationError(
            400,
            "등록 및 활성화된 알림 유형 또는 업무 구분이 아닙니다."
        );
    }

    /**
     * 활성 사용자 확인
     *
     * normalizeNotificationInput에서 중복 사용자 ID를 제거하므로
     * 조회 결과와 요청 대상 수를 비교하여 유효하지 않은 계정을 확인합니다.
     */
    const recipients = await tx.users.findMany({
        where: {
            user_id: {
                in: values.userIds,
            },
            is_active: true,
        },
        select: {
            user_id: true,
        },
    });

    if (recipients.length !== values.userIds.length) {
        throw new NotificationError(
            400,
            "사용할 수 없는 알림 수신자가 포함되어 있습니다."
        );
    }

    // 공통 알림 원본 등록
    const notification = await tx.notifications.create({
        data: {
            notification_type: values.notificationType,
            notification_title: values.title,
            notification_message: values.message,
            source_type: values.sourceType,
            source_id: values.sourceId,
            target_path: values.targetPath,
            create_user: values.actorEmployeeId,
        },
        select: {
            notification_id: true,
        },
    });

    /**
     * 사용자별 수신 정보 등록
     *
     * DB 파라미터 및 단일 쿼리 크기를 제한하기 위해
     * 기존과 동일하게 500명 단위로 나누어 저장합니다.
     * 모든 저장은 하나의 트랜잭션에 포함됩니다.
     */
    for (
        let offset = 0;
        offset < recipients.length;
        offset += 500
    ) {
        await tx.notification_recipients.createMany({
            data: recipients
                .slice(offset, offset + 500)
                .map((recipient) => ({
                    notification_id: notification.notification_id,
                    user_id: recipient.user_id,
                    create_user: values.actorEmployeeId,
                })),
        });
    }

    /**
     * 실제 저장된 알림 ID와 수신자 ID 반환
     *
     * 호출자는 전체 트랜잭션 커밋 이후 이 결과를
     * 실시간 알림 이벤트 발행에 사용합니다.
     */
    return {
        notificationId: notification.notification_id,
        userIds: recipients.map((recipient) => recipient.user_id),
    };
}

/**
 * 생성된 알림의 실시간 변경 이벤트를 발행합니다.
 *
 * 반드시 알림 생성에 사용한 전체 DB 트랜잭션의
 * 커밋이 완료된 이후에 호출해야 합니다.
 *
 * Redis에는 저장된 알림의 ID 및 변경 사실만 전달하며,
 * Redis 장애가 발생해도 이미 완료된 DB 저장은 유지됩니다.
 */
async function publishCreatedNotification(
    result: CreatedNotificationResult
): Promise<void> {

    await publishNotificationChangedEvent(
        result.userIds,
        {
            action: "CREATED",
            notificationId: result.notificationId,
            changedAt: new Date().toISOString(),
        }
    );
}

/**
 * 업무 서비스에서 독립적으로 호출하는 공통 알림 생성 함수
 *
 * 기존 시스템 알림 및 즉시 발송 호출 방식과 호환됩니다.
 * 자체 트랜잭션에서 알림을 저장한 후 이벤트를 발행합니다.
 *
 * 이미 시작된 업무 트랜잭션과 함께 저장해야 하는 경우에는
 * createNotificationInTransaction을 사용해야 합니다.
 */
async function createNotification(
    input: CreateNotificationInput
): Promise<number> {

    const result = await prisma.$transaction(
        async (tx) => createNotificationInTransaction(
            tx,
            input
        )
    );

    // DB 커밋 이후에만 실시간 이벤트를 발행합니다.
    await publishCreatedNotification(result);

    // 기존 호출부와 동일하게 알림 식별값만 반환합니다.
    return result.notificationId;
}

/**
 * 로그인 사용자의 알림 조회.
 * 복합 인덱스에 맞춰 user_id 및 notification_id를 기준으로 조회한다.
 * 전체 미읽음 개수 및 최신 미읽음은 페이지와 독립적으로 반환한다.
 */
async function getNotifications(
    userId: number,
    cursor: number | null = null,
    limit: number = NOTIFICATION_SETTINGS.PAGE_SIZE,
): Promise<NotificationList> {
    const [items, unreadCount, latestUnread] = await prisma.$transaction([
        prisma.notification_recipients.findMany({
            where: {
                user_id: userId,
                ...(cursor === null ? {} : { notification_id: { lt: cursor } }),
            },
            orderBy: { notification_id: "desc" },
            take: limit + 1,
            select: RECIPIENT_SELECT,
        }),
        prisma.notification_recipients.count({
            where: { user_id: userId, read_dt: null },
        }),
        prisma.notification_recipients.findMany({
            where: { user_id: userId, read_dt: null },
            orderBy: { notification_id: "desc" },
            take: NOTIFICATION_SETTINGS.MAX_TOASTS,
            select: RECIPIENT_SELECT,
        }),
    ], { isolationLevel: "RepeatableRead" });

    const page = items.slice(0, limit);
    return {
        items: page.map(toNotificationItem),
        unreadCount,
        latestUnread: latestUnread.map(toNotificationItem),
        nextCursor: items.length > limit ? page[page.length - 1].notification_id : null,
    };
}

/**
 * 읽음 처리.
 * 인증된 사용자 ID를 UPDATE 조건에 포함하여 다른 사용자의 알림 조작을 차단한다.
 * 이미 읽은 알림은 최초 읽음 시각을 유지한다.
 */
async function readNotifications(
    actor: { userId: number; employeeId: number },
    input: NotificationReadInput,
): Promise<{ updatedCount: number }> {
    const readDt = new Date();
    const updatedCount = await prisma.$transaction(async (tx) => {
        if (input.action === "ONE") {
            const exists = await tx.notification_recipients.findUnique({
                where: {
                    notification_id_user_id: {
                        notification_id: input.notificationId,
                        user_id: actor.userId,
                    },
                },
                select: { notification_id: true },
            });
            if (!exists) {
                // 존재 여부와 다른 사용자의 데이터 여부를 구분하여 노출하지 않는다.
                throw new NotificationError(404, "알림을 찾을 수 없습니다.");
            }
        }
        const result = await tx.notification_recipients.updateMany({
            where: {
                user_id: actor.userId,
                read_dt: null,
                ...(input.action === "ONE" ? { notification_id: input.notificationId } : {}),
            },
            data: {
                read_dt: readDt,
                update_user: actor.employeeId,
                update_dt: readDt,
            },
        });
        return result.count;
    });

    if (updatedCount > 0) {
        await publishNotificationChangedEvent([actor.userId], {
            action: "READ",
            changedAt: readDt.toISOString(),
        });
    }
    return { updatedCount };
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedCreateNotificationInTransaction = withServiceLogging(
    "NOTIFICATIONS",
    "createNotificationInTransaction",
    createNotificationInTransaction
);
export { tracedCreateNotificationInTransaction as createNotificationInTransaction };

const tracedPublishCreatedNotification = withServiceLogging(
    "NOTIFICATIONS",
    "publishCreatedNotification",
    publishCreatedNotification
);
export { tracedPublishCreatedNotification as publishCreatedNotification };

const tracedCreateNotification = withServiceLogging(
    "NOTIFICATIONS",
    "createNotification",
    createNotification
);
export { tracedCreateNotification as createNotification };

const tracedGetNotifications = withServiceLogging(
    "NOTIFICATIONS",
    "getNotifications",
    getNotifications
);
export { tracedGetNotifications as getNotifications };

const tracedReadNotifications = withServiceLogging(
    "NOTIFICATIONS",
    "readNotifications",
    readNotifications
);
export { tracedReadNotifications as readNotifications };
