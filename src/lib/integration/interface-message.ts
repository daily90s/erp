import { randomUUID } from "node:crypto";

/**
 * 인터페이스 메시지 고유 식별자 생성.
 *
 * ERP에서 생성한 message_id는 Oracle HUB와
 * ITSM까지 동일한 값을 사용한다.
 */
export function createMessageId(): string {
    return randomUUID();
}

/**
 * UUID Version 4 형식 검증.
 */
export function isValidMessageId(
    messageId: string,
): boolean {
    const uuidPattern =
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    return uuidPattern.test(messageId);
}