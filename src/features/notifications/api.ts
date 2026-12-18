import { createApiError } from "@/lib/api-error";
import type { NotificationList, NotificationReadInput } from "./types";

/** 현재 로그인 사용자 알림 조회. AbortSignal로 화면 종료 및 요청 교체를 처리한다. */
export async function getNotificationsApi(cursor: number | null = null, signal?: AbortSignal): Promise<NotificationList> {
    const query = cursor === null ? "" : `?cursor=${cursor}`;
    const response = await fetch(`/api/notifications${query}`, {
        cache: "no-store", signal,
    });
    if (!response.ok) {
        throw await createApiError(response, "알림을 조회하지 못했습니다.");
    }
    const body = await response.json() as { success: boolean; data?: NotificationList };
    if (!body.success || !body.data) {
        throw new Error("알림 조회 응답이 유효하지 않습니다.");
    }
    return body.data;
}

/** 개별/전체 알림 읽음 처리. 클라이언트에서 사용자 ID를 전송하지 않는다. */
export async function readNotificationsApi(input: NotificationReadInput): Promise<void> {
    const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        cache: "no-store",
    });
    if (!response.ok) {
        throw await createApiError(response, "알림을 읽음 처리하지 못했습니다.");
    }
}
