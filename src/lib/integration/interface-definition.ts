import { prisma } from "@/lib/database/prisma";
import {
    EXTERNAL_SYSTEM,
    INTERFACE_DIRECTION,
} from "./interface-codes";

/**
 * ERP에서 사용하는 인터페이스 정의.
 *
 * routeCode는 Oracle HUB와 동일해야 하며,
 * direction은 ERP를 기준으로 판단한다.
 */
export const ERP_INTERFACES = {
    DEPARTMENT_SEND: {
        interfaceCode: "ERP_DEPT_SEND",
        routeCode: "ERP_ITSM_DEPT",
        direction: INTERFACE_DIRECTION.SEND,
        tableName: "if_send_departments",
    },

    EMPLOYEE_SEND: {
        interfaceCode: "ERP_EMP_SEND",
        routeCode: "ERP_ITSM_EMP",
        direction: INTERFACE_DIRECTION.SEND,
        tableName: "if_send_employees",
    },

    USER_SEND: {
        interfaceCode: "ERP_USER_SEND",
        routeCode: "ERP_ITSM_USER",
        direction: INTERFACE_DIRECTION.SEND,
        tableName: "if_send_users",
    },

    PERMISSION_SEND: {
        interfaceCode: "ERP_PERMISSION_SEND",
        routeCode: "ERP_ITSM_PERMISSION",
        direction: INTERFACE_DIRECTION.SEND,
        tableName: "if_send_permissions",
    },

    INCIDENT_NOTICE_RECV: {
        interfaceCode: "ERP_INCIDENT_NOTICE_RECV",
        routeCode: "ITSM_ERP_INCIDENT_NOTICE",
        direction: INTERFACE_DIRECTION.RECV,
        tableName: "if_recv_system_incident_notices",
    },

    INSPECTION_RECV: {
        interfaceCode: "ERP_INSPECTION_RECV",
        routeCode: "ITSM_ERP_INSPECTION",
        direction: INTERFACE_DIRECTION.RECV,
        tableName: "if_recv_system_inspections",
    },

    CHANGE_RECV: {
        interfaceCode: "ERP_CHANGE_RECV",
        routeCode: "ITSM_ERP_CHANGE",
        direction: INTERFACE_DIRECTION.RECV,
        tableName: "if_recv_system_changes",
    },
} as const;

/** ERP 인터페이스 정의 식별자 */
export type ErpInterfaceKey = keyof typeof ERP_INTERFACES;

/**
 * 일반 Prisma Client와 트랜잭션 Client에서
 * 모두 사용할 수 있도록 조회 대상 기능만 지정한다.
 */
type InterfaceDefinitionDb = Pick<
    typeof prisma,
    "interfaces"
>;

/**
 * ERP 인터페이스 정의 조회 및 설정 검증.
 *
 * 인터페이스 활성 여부와 관계없이 설정을 조회한다.
 * 실제 송수신 실행 여부는 별도로 판단한다.
 */
export async function getInterfaceDefinition(
    key: ErpInterfaceKey,
    db: InterfaceDefinitionDb = prisma,
) {
    const expected = ERP_INTERFACES[key];

    const definition = await db.interfaces.findUnique({
        where: {
            interface_code: expected.interfaceCode,
        },
    });

    // DB에 인터페이스 정의가 등록되지 않은 경우
    if (!definition) {
        throw new Error(
            `인터페이스 정의가 존재하지 않습니다: ${expected.interfaceCode}`,
        );
    }

    const isSend =
        expected.direction === INTERFACE_DIRECTION.SEND;

    const expectedSource = isSend
        ? EXTERNAL_SYSTEM.ERP
        : EXTERNAL_SYSTEM.INTERFACE;

    const expectedTarget = isSend
        ? EXTERNAL_SYSTEM.INTERFACE
        : EXTERNAL_SYSTEM.ERP;

    // DB 설정과 소스코드의 연계 정의가 일치하는지 검증
    if (
        definition.route_code !== expected.routeCode ||
        definition.direction_code !== expected.direction ||
        definition.interface_table_name !== expected.tableName ||
        definition.source_system_code !== expectedSource ||
        definition.target_system_code !== expectedTarget
    ) {
        throw new Error(
            `인터페이스 설정이 일치하지 않습니다: ${expected.interfaceCode}`,
        );
    }

    return definition;
}