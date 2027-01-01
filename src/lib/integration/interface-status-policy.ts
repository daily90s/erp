import {
    INTERFACE_DIRECTION,
    INTERFACE_STATUS,
    type InterfaceDirectionCode,
    type InterfaceStatusCode,
} from "./interface-codes";

/**
 * 현재 상태에서 변경 가능한 다음 상태 목록.
 */
type StatusTransitions = Partial<
    Record<
        InterfaceStatusCode,
        readonly InterfaceStatusCode[]
    >
>;

/**
 * 송수신 방향별 상태 전이 정책.
 *
 * 정의되지 않은 상태 변경은 허용하지 않는다.
 */
const TRANSITIONS: Record<
    InterfaceDirectionCode,
    StatusTransitions
> = {
    [INTERFACE_DIRECTION.SEND]: {
        [INTERFACE_STATUS.PENDING]: [
            INTERFACE_STATUS.PROCESSING,
        ],

        [INTERFACE_STATUS.PROCESSING]: [
            INTERFACE_STATUS.SENT,
            INTERFACE_STATUS.RETRY,
            INTERFACE_STATUS.FAILED,
            INTERFACE_STATUS.SKIPPED,
        ],

        [INTERFACE_STATUS.SENT]: [
            INTERFACE_STATUS.ACKED,
        ],

        [INTERFACE_STATUS.RETRY]: [
            INTERFACE_STATUS.PROCESSING,
        ],
    },

    [INTERFACE_DIRECTION.RECV]: {
        [INTERFACE_STATUS.PENDING]: [
            INTERFACE_STATUS.PROCESSING,
        ],

        [INTERFACE_STATUS.PROCESSING]: [
            INTERFACE_STATUS.RECEIVED,
            INTERFACE_STATUS.RETRY,
            INTERFACE_STATUS.FAILED,
            INTERFACE_STATUS.SKIPPED,
        ],

        [INTERFACE_STATUS.RECEIVED]: [
            INTERFACE_STATUS.APPLIED,
            INTERFACE_STATUS.RETRY,
            INTERFACE_STATUS.FAILED,
            INTERFACE_STATUS.SKIPPED,
        ],

        [INTERFACE_STATUS.RETRY]: [
            INTERFACE_STATUS.PROCESSING,
        ],
    },
};

/**
 * 상태 변경 가능 여부 확인.
 */
export function canTransition(
    direction: InterfaceDirectionCode,
    currentStatus: InterfaceStatusCode,
    nextStatus: InterfaceStatusCode,
): boolean {
    const allowedStatuses =
        TRANSITIONS[direction][currentStatus] ?? [];

    return allowedStatuses.includes(nextStatus);
}

/**
 * 잘못된 상태 변경 방지.
 *
 * 상태 변경이 허용되지 않으면 예외를 발생시킨다.
 */
export function assertTransition(
    direction: InterfaceDirectionCode,
    currentStatus: InterfaceStatusCode,
    nextStatus: InterfaceStatusCode,
): void {
    if (
        !canTransition(
            direction,
            currentStatus,
            nextStatus,
        )
    ) {
        throw new Error(
            `허용되지 않은 인터페이스 상태 변경: ` +
            `${direction} ${currentStatus} → ${nextStatus}`,
        );
    }
}

/**
 * 정상 처리 또는 실패로 종료된 상태 확인.
 *
 * FAILED 상태의 수동 재처리는 추후 별도로 구현한다.
 */
export function isTerminalStatus(
    direction: InterfaceDirectionCode,
    status: InterfaceStatusCode,
): boolean {
    if (
        status === INTERFACE_STATUS.FAILED ||
        status === INTERFACE_STATUS.SKIPPED
    ) {
        return true;
    }

    if (direction === INTERFACE_DIRECTION.SEND) {
        return status === INTERFACE_STATUS.ACKED;
    }

    return status === INTERFACE_STATUS.APPLIED;
}