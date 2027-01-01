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
 * 사원 송신용 업무 스냅샷
 *
 * 업무 원본의 연계 대상 컬럼만 정의합니다.
 * 휴대전화, 생년월일, 입사일, 회원가입 여부 및 인증 비밀은 제외합니다.
 */
export interface EmployeeSnapshot {
    employee_id: number;
    employee_number: string;
    employee_name: string;
    department_id: number;
    email: string | null;
    employment_status: string;
    create_dt: Date;
    update_dt: Date | null;
}

/**
 * ERP 재직 상태를 외부 연계의 사용 여부(Y/N)로 변환합니다.
 *
 * EMPLOYED: 재직 → Y
 * ON_LEAVE: 휴직 → Y
 * RESIGNED: 퇴사 → N
 *
 * 정의되지 않은 상태는 임의로 변환하지 않고 예외를 발생시킵니다.
 *
 * @param employmentStatus - ERP 재직 상태 코드
 * @returns 외부 시스템 사원 사용 여부
 */
export function resolveEmployeeUseYn(
    employmentStatus: string
): "Y" | "N" {
    switch (employmentStatus) {
        case "EMPLOYED":
        case "ON_LEAVE":
            return "Y";

        case "RESIGNED":
            return "N";

        default:
            throw new Error(
                "지원하지 않는 사원 연계 재직 상태: " + employmentStatus
            );
    }
}

/**
 * 사원 송신 메시지 및 처리 이력 생성
 *
 * 업무 서비스와 동일한 트랜잭션을 전달받아 원본 변경, PENDING 메시지,
 * source_version 및 PREPARE 이력을 하나의 작업으로 저장합니다.
 *
 * 이 함수는 실제 외부 송신을 수행하지 않습니다.
 * 이후 배치가 준비된 메시지를 조회하고 외부 시스템에 전달합니다.
 *
 * @param tx - 업무 서비스의 Prisma 트랜잭션 클라이언트
 * @param employee - 원본 사원 변경 시점의 스냅샷
 * @param operationType - 연계 작업 유형 (기본 UPSERT)
 * @param createUser - 감사용 작업자 사원 ID
 * @returns 버전이 기록된 송신 메시지
 */
export async function prepareEmployeeMessage(
    tx: Prisma.TransactionClient,
    employee: EmployeeSnapshot,
    operationType: InterfaceOperationCode = INTERFACE_OPERATION.UPSERT,
    createUser: number | null = null
) {
    // 1. ERP_EMP_SEND 정의를 조회합니다.
    // 로컬 interface_id는 하드코딩하지 않고 DB에서 확인합니다.
    const definition = await getInterfaceDefinition("EMPLOYEE_SEND", tx);

    // 2. 메시지 ID와 연계용 사용 여부를 준비합니다.
    const messageId = createMessageId();
    const useYn = resolveEmployeeUseYn(employee.employment_status);

    // 수정 일시가 없으면 원본 등록 일시를 사용합니다.
    const sourceUpdateDt = employee.update_dt ?? employee.create_dt;

    // 3. 사원 송신 테이블에 PENDING 메시지를 저장합니다.
    // 명시한 업무 컬럼만 적재하여 불필요한 개인정보를 제외합니다.
    const message = await tx.if_send_employees.create({
        data: {
            interface_id: definition.interface_id,
            message_id: messageId,
            operation_type_code: operationType,
            source_update_dt: sourceUpdateDt,
            process_status_code: INTERFACE_STATUS.PENDING,
            retry_count: 0,

            employee_id: employee.employee_id,
            employee_number: employee.employee_number,
            employee_name: employee.employee_name,
            department_id: employee.department_id,
            email: employee.email,
            use_yn: useYn,

            create_user: createUser,
        },
    });

    // 4. 자동 증가 ID를 원본 버전으로 사용합니다.
    // BigInt를 Number로 변환하면 큰 값에서 정밀도가 손실될 수 있습니다.
    const versionedMessage = await tx.if_send_employees.update({
        where: {
            if_id: message.if_id,
        },
        data: {
            source_version: message.if_id,
        },
    });

    // 5. 동일 interface_id와 message_id로 PREPARE 이력을 생성합니다.
    // 전역 prisma 대신 호출자가 전달한 tx를 사용합니다.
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
