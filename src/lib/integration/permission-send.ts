import type { Prisma } from "@/generated/prisma/client";
import { isSystemManagementDepartment } from "@/lib/permissions/system-management-policy";

import {
    INTERFACE_OPERATION,
    INTERFACE_PROCESS_TYPE,
    INTERFACE_STATUS,
} from "./interface-codes";

import { getInterfaceDefinition } from "./interface-definition";
import { createMessageId } from "./interface-message";
import { recordInterfaceHistory } from "./interface-history";

/**
 * ERP → ITSM 권한 스냅샷 변경 사유
 *
 * - 승인된 업무 처리 경로를 식별하는 고정 코드
 * - 화면 입력이나 본인인증 정보 등 개인정보를 기록하지 않음
 */
export const PERMISSION_CHANGE_REASON = {
    INITIAL_LOAD: "INITIAL_LOAD",
    USER_REGISTERED: "USER_REGISTERED",
    USER_ROLE_ASSIGNED: "USER_ROLE_ASSIGNED",
    USER_ROLE_REMOVED: "USER_ROLE_REMOVED",
    USER_ROLES_CHANGED: "USER_ROLES_CHANGED",
    ROLE_STATUS_CHANGED: "ROLE_STATUS_CHANGED",
    EMPLOYEE_DEPARTMENT_CHANGED: "EMPLOYEE_DEPARTMENT_CHANGED",
    DEPARTMENT_PERMISSION_CHANGED: "DEPARTMENT_PERMISSION_CHANGED",
} as const;

export type PermissionChangeReason =
    typeof PERMISSION_CHANGE_REASON[keyof typeof PERMISSION_CHANGE_REASON];

type PermissionYn = "Y" | "N";

/**
 * ITSM에 전달할 권한 데이터
 *
 * - 권한 정보는 실제 사용자 계정(user_id)에 연결
 * - ADMIN, 시스템 관리 부서, ITSM 운영담당 여부를 독립적으로 관리
 * - ERP 상세 기능 권한 및 권한 상속 관계는 송신하지 않음
 */
export interface PermissionSnapshot {
    user_id: number;
    is_admin: PermissionYn;
    is_system_mgr: PermissionYn;
    is_it_operator: PermissionYn;
}

/** 권한 판정에 필요한 최소 조회 필드 */
type PermissionSource = {
    user_id: number;
    employees: {
        departments: {
            is_system_mgr: boolean;
            use_yn: string;
        };
    };
    user_roles: {
        roles: {
            role_code: string;
            is_system: boolean;
            use_yn: string;
        };
    }[];
};

/**
 * 원본 사용자 정보에서 ITSM 권한 스냅샷을 생성합니다.
 *
 * - ADMIN: 직접 부여된 유효한 시스템 ADMIN 역할
 * - 시스템 관리 부서: 활성 부서의 is_system_mgr=true
 * - ITSM 운영담당: 직접 부여된 활성 ITSM_OPERATOR 역할
 *
 * 계정의 is_active 및 사원의 재직 상태는 사용자·사원 연계가
 * 따로 관리하므로 이 함수에서 세 가지 권한을 강제로 N으로 변경하지 않습니다.
 * 수신 시스템은 계정·사원 유효성까지 함께 검사해야 합니다.
 */
export function resolvePermissionSnapshot(
    user: PermissionSource
): PermissionSnapshot {
    const isAdmin = user.user_roles.some(({ roles }) =>
        roles.role_code === "ADMIN" &&
        roles.is_system &&
        roles.use_yn === "Y"
    );

    const isSystemMgr = isSystemManagementDepartment(
        user.employees.departments
    );

    const isItOperator = user.user_roles.some(({ roles }) =>
        roles.role_code === "ITSM_OPERATOR" &&
        roles.use_yn === "Y"
    );

    return {
        user_id: user.user_id,
        is_admin: isAdmin ? "Y" : "N",
        is_system_mgr: isSystemMgr ? "Y" : "N",
        is_it_operator: isItOperator ? "Y" : "N",
    };
}

/**
 * 업무 변경 전후에 실제 권한 값이 달라졌는지 비교합니다.
 *
 * 단순 역할명 변경, 일반 업무 역할 변경, 동일 상태 저장은
 * 세 가지 권한 값에 영향이 없으면 송신 대상에서 제외합니다.
 */
export function hasPermissionSnapshotChanged(
    previous: PermissionSnapshot,
    current: PermissionSnapshot
): boolean {
    if (previous.user_id !== current.user_id) {
        throw new Error("권한 스냅샷의 사용자 ID가 일치하지 않습니다.");
    }

    return (
        previous.is_admin !== current.is_admin ||
        previous.is_system_mgr !== current.is_system_mgr ||
        previous.is_it_operator !== current.is_it_operator
    );
}

/**
 * 업무 트랜잭션 안에서 연계 대상 사용자의 현재 권한을 조회합니다.
 *
 * - 사용자, 부서 또는 직접 역할 부여 관계로 대상 범위를 지정
 * - 계정이 없는 사원은 조회 대상에 포함하지 않음
 * - 비밀번호·인증 버전·개인정보는 조회하지 않음
 * - 업무 호출자는 기존 공통 ADMIN 행 잠금을 먼저 획득해야 함
 *
 * @param tx 원본 업무 변경에 사용하는 Prisma 트랜잭션
 * @param where 대상 사용자 조회 조건
 */
export async function capturePermissionSnapshots(
    tx: Prisma.TransactionClient,
    where: Prisma.usersWhereInput
): Promise<PermissionSnapshot[]> {
    const users = await tx.users.findMany({
        where,
        select: {
            user_id: true,
            employees: {
                select: {
                    departments: {
                        select: {
                            is_system_mgr: true,
                            use_yn: true,
                        },
                    },
                },
            },
            user_roles: {
                where: {
                    roles: {
                        role_code: {
                            in: ["ADMIN", "ITSM_OPERATOR"],
                        },
                        use_yn: "Y",
                    },
                },
                select: {
                    roles: {
                        select: {
                            role_code: true,
                            is_system: true,
                            use_yn: true,
                        },
                    },
                },
            },
        },
        orderBy: {
            user_id: "asc",
        },
    });

    return users.map(resolvePermissionSnapshot);
}

/** 신규 및 변경 메시지에 사용하는 권한 송신 작업 유형 */
type PermissionOperation =
    | typeof INTERFACE_OPERATION.INSERT
    | typeof INTERFACE_OPERATION.UPDATE
    | typeof INTERFACE_OPERATION.UPSERT;

/**
 * 실제 권한 송신 메시지와 PREPARE 처리 이력을 저장합니다.
 *
 * - 호출자가 획득한 업무 트랜잭션을 그대로 사용
 * - 한 행당 독립 UUID 및 source_version 부여
 * - 권한 회수는 전체 권한 스냅샷의 N 변화를 UPDATE로 기록
 * - 메시지를 삭제하거나 계정을 비활성화하는 작업이 아님
 *
 * @param interfaceId 조회된 로컬 ERP 인터페이스 정의 ID
 * @param snapshot 변경 후 권한 스냅샷
 * @param reason 업무 변경 사유
 * @param actorEmployeeId 감사용 작업자 사원 ID
 * @param sourceUpdateDt 원본 업무 변경 시각
 */
async function writePermissionMessage(
    tx: Prisma.TransactionClient,
    interfaceId: bigint,
    snapshot: PermissionSnapshot,
    operationType: PermissionOperation,
    reason: PermissionChangeReason,
    actorEmployeeId: number | null,
    sourceUpdateDt: Date
) {
    const messageId = createMessageId();

    // 1. 변경이 확정된 최종 권한을 PENDING 상태로 저장합니다.
    const message = await tx.if_send_permissions.create({
        data: {
            interface_id: interfaceId,
            message_id: messageId,
            operation_type_code: operationType,
            source_update_dt: sourceUpdateDt,
            process_status_code: INTERFACE_STATUS.PENDING,
            retry_count: 0,

            user_id: snapshot.user_id,
            is_admin: snapshot.is_admin,
            is_system_mgr: snapshot.is_system_mgr,
            is_it_operator: snapshot.is_it_operator,
            permission_change_reason: reason,

            create_user: actorEmployeeId,
        },
    });

    // 2. 송신 행의 자동 증가 ID를 변경 버전으로 확정합니다.
    // BigInt를 Number로 변환하지 않습니다.
    const versionedMessage = await tx.if_send_permissions.update({
        where: {
            if_id: message.if_id,
        },
        data: {
            source_version: message.if_id,
        },
    });

    // 3. 송신 메시지와 동일한 식별자로 PREPARE 이력을 등록합니다.
    await recordInterfaceHistory(
        {
            interfaceId,
            messageId,
            processType: INTERFACE_PROCESS_TYPE.PREPARE,
            processStatus: INTERFACE_STATUS.PENDING,
            retryCount: 0,
            createUser: actorEmployeeId ?? undefined,
        },
        tx
    );

    return versionedMessage;
}

/**
 * 사원 본인 회원가입으로 신규 계정이 생성되면 초기 권한을 기록합니다.
 *
 * 세 권한 모두 N이어도 신규 사용자에 대한 초기 권한 행은 필요합니다.
 * 사용자 계정 INSERT 및 초기 권한 INSERT는 동일 업무 tx에서 커밋합니다.
 */
export async function prepareInitialPermissionMessage(
    tx: Prisma.TransactionClient,
    userId: number,
    actorEmployeeId: number,
    sourceUpdateDt: Date
) {
    const snapshots = await capturePermissionSnapshots(tx, {
        user_id: userId,
    });

    if (snapshots.length !== 1) {
        throw new Error("초기 권한 송신 대상 사용자가 존재하지 않습니다.");
    }

    const definition = await getInterfaceDefinition("PERMISSION_SEND", tx);

    return writePermissionMessage(
        tx,
        definition.interface_id,
        snapshots[0],
        INTERFACE_OPERATION.INSERT,
        PERMISSION_CHANGE_REASON.USER_REGISTERED,
        actorEmployeeId,
        sourceUpdateDt
    );
}

/**
 * 업무 변경 전 스냅샷과 변경 후 데이터를 비교하여 송신합니다.
 *
 * - 대상마다 실제 권한이 달라진 경우에만 UPDATE 한 건 생성
 * - 여러 역할을 한 번에 저장하더라도 최종 권한을 한 번만 송신
 * - 여러 사용자가 영향을 받는 부서/역할 변경은 사용자별 메시지 생성
 * - 변경 대상이 없는 경우 정의 조회 및 송신 DB 쓰기를 하지 않음
 * - 작업자 user_id를 employees.employee_id로 변환하여 감사 컬럼에 기록
 *
 * 원본 업무 데이터와 메시지 및 PREPARE 이력은 동일 tx에 속합니다.
 * 실패 예외는 호출자에게 전파되며 업무 변경 전체를 롤백합니다.
 */
export async function prepareChangedPermissionMessages(
    tx: Prisma.TransactionClient,
    previous: PermissionSnapshot[],
    reason: PermissionChangeReason,
    currentUserId: number,
    sourceUpdateDt: Date = new Date()
): Promise<number> {
    if (previous.length === 0) {
        return 0;
    }

    const previousById = new Map(
        previous.map((snapshot) => [snapshot.user_id, snapshot])
    );

    const current = await capturePermissionSnapshots(tx, {
        user_id: {
            in: [...previousById.keys()],
        },
    });

    // 이 처리 경로는 계정 삭제가 아닌 권한 수정 트랜잭션입니다.
    // 이전에 존재한 계정이 사라지면 불완전한 권한 송신을 방지합니다.
    if (current.length !== previousById.size) {
        throw new Error("권한 송신 대상 사용자 정보가 변경되었습니다.");
    }

    const changed = current.filter((snapshot) => {
        const before = previousById.get(snapshot.user_id);

        if (!before) {
            throw new Error("권한 변경 전 사용자 스냅샷이 존재하지 않습니다.");
        }

        return hasPermissionSnapshotChanged(before, snapshot);
    });

    if (changed.length === 0) {
        return 0;
    }

    // 다수 사용자 변경 시에도 인터페이스 정의와 감사 작업자는 한 번만 조회합니다.
    const definition = await getInterfaceDefinition("PERMISSION_SEND", tx);

    const actor = await tx.users.findUniqueOrThrow({
        where: {
            user_id: currentUserId,
        },
        select: {
            employee_id: true,
        },
    });

    // 동일 업무 tx 안에서 사용자별 최종 스냅샷을 순차 적재합니다.
    for (const snapshot of changed) {
        await writePermissionMessage(
            tx,
            definition.interface_id,
            snapshot,
            INTERFACE_OPERATION.UPDATE,
            reason,
            actor.employee_id,
            sourceUpdateDt
        );
    }

    return changed.length;
}

/**
 * 기존 사용자 초기 일괄 적재용 권한 스냅샷을 생성합니다.
 *
 * - 회원가입 이벤트와 구분하여 INITIAL_LOAD 사유를 기록
 * - 기존 대상에도 적용할 수 있도록 UPSERT 작업 유형 사용
 * - 수동 CLI에는 인증된 작업자가 없으므로 감사 ID는 NULL
 * - 실제 권한 판정 및 버전/이력 기록은 기존 모듈과 동일
 *
 * 호출자는 초기 적재 중복 방지 및 트랜잭션을 관리해야 합니다.
 */
export async function prepareBaselinePermissionMessage(
    tx: Prisma.TransactionClient,
    snapshot: PermissionSnapshot,
    sourceUpdateDt: Date
) {
    const definition = await getInterfaceDefinition("PERMISSION_SEND", tx);

    return writePermissionMessage(
        tx,
        definition.interface_id,
        snapshot,
        INTERFACE_OPERATION.UPSERT,
        PERMISSION_CHANGE_REASON.INITIAL_LOAD,
        null,
        sourceUpdateDt
    );
}
