import type { Prisma } from "@/generated/prisma/client";

import {
    INTERFACE_OPERATION,
    INTERFACE_PROCESS_TYPE,
    INTERFACE_STATUS,
    type InterfaceOperationCode,
} from "./interface-codes";

import {
    getInterfaceDefinition,
} from "./interface-definition";

import {
    createMessageId,
} from "./interface-message";

import {
    recordInterfaceHistory,
} from "./interface-history";

/**
 * ERP 부서 송신에 필요한 원천 데이터.
 *
 * 업무 테이블 전체를 전달하지 않고
 * 연계에 필요한 컬럼만 정의한다.
 */
export interface DepartmentSnapshot {
    department_id: number;
    department_code: string;
    department_name: string;
    is_system_mgr: boolean;
    use_yn: string;
    create_dt: Date;
    update_dt: Date | null;
}

/**
 * 부서 송신 메시지 생성.
 *
 * 반드시 호출자의 트랜잭션 안에서 실행한다.
 * 부서 변경 및 메시지 등록을 하나의 작업으로 처리한다.
 */
export async function prepareDepartmentMessage(
    tx: Prisma.TransactionClient,
    department: DepartmentSnapshot,
    operationType: InterfaceOperationCode =
    INTERFACE_OPERATION.UPSERT,
    createUser: number | null = null,
) {
    // 부서 사용 여부 값 검증
    if (
        department.use_yn !== "Y" &&
        department.use_yn !== "N"
    ) {
        throw new Error(
            "부서 사용 여부는 Y 또는 N이어야 합니다.",
        );
    }

    // ERP 부서 송신 인터페이스 정의 조회
    const definition = await getInterfaceDefinition(
        "DEPARTMENT_SEND",
        tx,
    );

    // 신규 메시지 UUID 생성
    const messageId = createMessageId();

    // 원천 데이터의 최종 변경 시각
    const sourceUpdateDt =
        department.update_dt ?? department.create_dt;

    // 부서 송신 대기 메시지 등록
    const message =
        await tx.if_send_departments.create({
            data: {
                interface_id: definition.interface_id,
                message_id: messageId,
                operation_type_code: operationType,

                source_update_dt: sourceUpdateDt,

                process_status_code:
                INTERFACE_STATUS.PENDING,

                retry_count: 0,

                department_id:
                department.department_id,

                department_code:
                department.department_code,

                department_name:
                department.department_name,

                is_system_mgr:
                    department.is_system_mgr
                        ? "Y"
                        : "N",

                use_yn: department.use_yn,

                create_user: createUser,
            },
        });

    /**
     * ERP 송신 테이블의 자동 증가 PK를
     * 이번 메시지의 원천 버전으로 사용한다.
     */
    const versionedMessage =
        await tx.if_send_departments.update({
            where: {
                if_id: message.if_id,
            },
            data: {
                source_version: message.if_id,
            },
        });

    // 송신 준비 이력 등록
    await recordInterfaceHistory(
        {
            interfaceId: definition.interface_id,
            messageId,

            processType:
            INTERFACE_PROCESS_TYPE.PREPARE,

            processStatus:
            INTERFACE_STATUS.PENDING,

            retryCount: 0,

            createUser: createUser ?? undefined,
        },
        tx,
    );

    return versionedMessage;
}