import {
    areActiveBuiltinCodes,
} from "@/features/common-codes/service";
import { prisma } from "@/lib/database/prisma";
import { publishNotificationChangedEvent } from "@/lib/events/event-bus";
import type { Prisma } from "@/generated/prisma/client";
import type { CreateNotificationInput, NotificationItem, NotificationList, NotificationReadInput } from "./types";
import { NOTIFICATION_SETTINGS } from "./policy";
import { normalizeNotificationInput, NotificationError } from "./validation";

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
 * 업무 서비스 내부에서만 호출하는 알림 생성 함수.
 *
 * - 수신 대상 권한/개인정보 범위는 호출하는 업무 서비스에서 결정한다.
 * - 활성 사용자만 수신자로 지정 가능하며 중복 ID는 제거한다.
 * - 알림 원본과 수신자 저장을 하나의 트랜잭션에서 완료한다.
 * - Redis에는 커밋 이후 알림 ID와 변경 사실만 발행한다.
 */
export async function createNotification(input: CreateNotificationInput): Promise<number> {
    const values = normalizeNotificationInput(input);

    const id = await prisma.$transaction(async (tx) => {
        // 업무상 정의되고 DB에 등록된 활성 알림 유형만 저장할 수 있다.
        if (
            !await areActiveBuiltinCodes(tx, [["NOTIFICATION_TYPE", values.notificationType]])
        ) {
            throw new NotificationError(
                400,
                "등록된 알림 유형이 아닙니다."
            );
        }
        const recipients = await tx.users.findMany({
            where: { user_id: { in: values.userIds }, is_active: true },
            select: { user_id: true },
        });

        if (recipients.length !== values.userIds.length) {
            throw new NotificationError(400, "사용할 수 없는 알림 수신자가 포함되어 있습니다.");
        }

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
            select: { notification_id: true },
        });

        // DB 파라미터 및 한 번에 실행되는 쿼리 크기를 제한한다.
        for (let offset = 0; offset < recipients.length; offset += 500) {
            await tx.notification_recipients.createMany({
                data: recipients.slice(offset, offset + 500).map((recipient) => ({
                    notification_id: notification.notification_id,
                    user_id: recipient.user_id,
                    create_user: values.actorEmployeeId,
                })),
            });
        }

        return notification.notification_id;
    });

    await publishNotificationChangedEvent(values.userIds, {
        action: "CREATED",
        notificationId: id,
        changedAt: new Date().toISOString(),
    });

    return id;
}

/**
 * 로그인 사용자의 알림 조회.
 * 복합 인덱스에 맞춰 user_id 및 notification_id를 기준으로 조회한다.
 * 전체 미읽음 개수 및 최신 미읽음은 페이지와 독립적으로 반환한다.
 */
export async function getNotifications(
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
export async function readNotifications(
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
