import type { Prisma } from "@/generated/prisma/client";

import {
    INTERFACE_OPERATION,
    INTERFACE_PROCESS_TYPE,
    INTERFACE_STATUS,
    type InterfaceOperationCode,
} from "./interface-codes";

import { getInterfaceDefinition } from "./interface-definition";
import { createMessageId } from "./interface-message";
import { recordInterfaceHistory } from "./interface-history";

/**
 * 사용자 계정 송신용 스냅샷
 *
 * - ERP 계정의 고유 ID, 사원 ID, 로그인 ID, 활성 상태만 연계
 * - 생성 또는 변경 일시를 명시적으로 전달
 * - 비밀번호 및 해시, 인증 버전, 잠금 상태, 로그인 기록,
 *   세션 및 본인인증 정보는 연계 대상에서 제외
 */
export interface UserSnapshot {
    user_id: number;
    employee_id: number;
    login_id: string;
    is_active: boolean;
    source_update_dt: Date;
}

/**
 * 사용자 계정 활성 상태를 인터페이스 CHAR(1) 값으로 변환합니다.
 *
 * - true: 활성 계정 → Y
 * - false: 비활성 계정 → N
 *
 * 잠금 여부(is_locked), 사원 재직 상태 및 역할 권한과는 구분합니다.
 *
 * @param isActive ERP 사용자 계정 활성 상태
 * @returns 외부 사용자 계정 활성 여부
 */
export function resolveUserActiveYn(isActive: boolean): "Y" | "N" {
    return isActive ? "Y" : "N";
}

/**
 * 사용자 계정 송신 메시지와 PREPARE 이력을 생성합니다.
 *
 * - ERP_USER_SEND 인터페이스 정의 조회
 * - UUID 기반 신규 메시지 식별
 * - PENDING 상태의 사용자 송신 스냅샷 저장
 * - 자동 증가 if_id를 source_version으로 확정
 * - 메시지와 동일한 트랜잭션에서 처리 이력 저장
 *
 * 이 함수는 외부 시스템을 직접 호출하지 않습니다.
 * 업무 서비스가 전달한 tx를 사용하므로 메시지 또는 이력 생성 실패 시
 * 계정 등록·활성 상태 변경도 동일하게 롤백됩니다.
 *
 * @param tx 업무 서비스의 Prisma 트랜잭션
 * @param user 사용자 계정 연계 스냅샷
 * @param operationType 연계 작업 유형 (기본값 UPSERT)
 * @param createUser 송신 감사용 작업자 사원 ID
 * @returns source_version까지 기록한 사용자 송신 메시지
 */
export async function prepareUserMessage(
    tx: Prisma.TransactionClient,
    user: UserSnapshot,
    operationType: InterfaceOperationCode = INTERFACE_OPERATION.UPSERT,
    createUser: number | null = null
) {
    // 1. 로컬 사용자 송신 정의를 조회합니다.
    // interface_id는 환경에 따라 달라지므로 숫자를 하드코딩하지 않습니다.
    const definition = await getInterfaceDefinition("USER_SEND", tx);

    // 2. 메시지 UUID와 계정 활성 상태를 준비합니다.
    const messageId = createMessageId();
    const activeYn = resolveUserActiveYn(user.is_active);

    // 3. 사용자 송신 테이블에 필요한 데이터만 명시적으로 적재합니다.
    // 원본 사용자 객체 전체를 저장하지 않아 인증 비밀의 유출을 방지합니다.
    const message = await tx.if_send_users.create({
        data: {
            interface_id: definition.interface_id,
            message_id: messageId,
            operation_type_code: operationType,
            source_update_dt: user.source_update_dt,
            process_status_code: INTERFACE_STATUS.PENDING,
            retry_count: 0,

            user_id: user.user_id,
            employee_id: user.employee_id,
            login_id: user.login_id,
            is_active: activeYn,

            create_user: createUser,
        },
    });

    // 4. 동일 송신 테이블의 자동 증가 ID를 버전으로 사용합니다.
    // BigInt를 Number로 변환하지 않습니다.
    const versionedMessage = await tx.if_send_users.update({
        where: {
            if_id: message.if_id,
        },
        data: {
            source_version: message.if_id,
        },
    });

    // 5. 같은 interface_id와 message_id로 송신 준비 이력을 생성합니다.
    // 메시지 및 업무 데이터와 동일 트랜잭션을 사용합니다.
    await recordInterfaceHistory(
        {
            interfaceId: definition.interface_id,
            messageId,
            processType: INTERFACE_PROCESS_TYPE.PREPARE,
            processStatus: INTERFACE_STATUS.PENDING,
            retryCount: 0,
            createUser: createUser ?? undefined,
        },
        tx
    );

    return versionedMessage;
}
