import { prisma } from "@/lib/database/prisma";
import {
    type InterfaceProcessTypeCode,
    type InterfaceStatusCode,
} from "./interface-codes";
import { isValidMessageId } from "./interface-message";

/**
 * 인터페이스 처리 이력 등록에 필요한 입력 정보.
 */
export interface InterfaceHistoryInput {
    interfaceId: bigint;
    messageId: string;

    batchHistoryId?: bigint;

    processType: InterfaceProcessTypeCode;
    processStatus: InterfaceStatusCode;

    executorId?: number;
    createUser?: number;

    startDt?: Date;
    endDt?: Date;

    retryCount?: number;

    errorCode?: string;
    errorMessage?: string;
}

/**
 * 일반 Client와 트랜잭션 Client에서 모두 사용 가능하도록
 * 처리 이력 테이블 기능만 지정한다.
 */
type InterfaceHistoryDb = Pick<
    typeof prisma,
    "interface_histories"
>;

/**
 * 완료된 하나의 인터페이스 처리 단계에 대한 이력을 등록한다.
 *
 * 기존 이력은 수정하지 않고 새로운 이력 행을 추가한다.
 */
export async function recordInterfaceHistory(
    input: InterfaceHistoryInput,
    db: InterfaceHistoryDb = prisma,
) {
    // 메시지 식별자 검증
    if (!isValidMessageId(input.messageId)) {
        throw new Error(
            "유효하지 않은 인터페이스 메시지 ID입니다.",
        );
    }

    // 재시도 횟수 검증
    const retryCount = input.retryCount ?? 0;

    if (
        !Number.isInteger(retryCount) ||
        retryCount < 0 ||
        retryCount > 2147483647
    ) {
        throw new Error(
            "유효하지 않은 재시도 횟수입니다.",
        );
    }

    // 처리 시작 및 종료 시간 설정
    const now = new Date();

    const startDt = input.startDt ?? now;
    const endDt = input.endDt ?? now;

    if (
        !Number.isFinite(startDt.getTime()) ||
        !Number.isFinite(endDt.getTime()) ||
        endDt.getTime() < startDt.getTime()
    ) {
        throw new Error(
            "인터페이스 처리 시간이 올바르지 않습니다.",
        );
    }

    // 오류 코드 최대 길이 검증
    if (
        input.errorCode !== undefined &&
        input.errorCode.length > 100
    ) {
        throw new Error(
            "오류 코드는 100자를 초과할 수 없습니다.",
        );
    }

    // 인터페이스 처리 이력 등록
    return db.interface_histories.create({
        data: {
            interface_id: input.interfaceId,
            message_id: input.messageId,

            batch_history_id:
                input.batchHistoryId ?? null,

            process_type_code: input.processType,
            process_status_code: input.processStatus,

            executor_id: input.executorId ?? null,

            start_dt: startDt,
            end_dt: endDt,

            retry_count: retryCount,

            error_code: input.errorCode ?? null,
            error_message: input.errorMessage ?? null,

            create_user: input.createUser ?? null,
        },
    });
}