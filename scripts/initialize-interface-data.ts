import type { Prisma } from "../src/generated/prisma/client";

import { prisma } from "../src/lib/database/prisma";
import { lockAdminRole } from "../src/lib/database/db-lock";

import {
    INTERFACE_OPERATION,
    INTERFACE_PROCESS_TYPE,
    INTERFACE_STATUS,
} from "../src/lib/integration/interface-codes";
import { getInterfaceDefinition } from "../src/lib/integration/interface-definition";
import { prepareDepartmentMessage } from "../src/lib/integration/department-send";
import { prepareEmployeeMessage } from "../src/lib/integration/employee-send";
import { prepareUserMessage } from "../src/lib/integration/user-send";
import {
    capturePermissionSnapshots,
    prepareBaselinePermissionMessage,
} from "../src/lib/integration/permission-send";

/**
 * STEP 19-11 ERP 초기 송신 스냅샷 생성
 *
 * - 기본 실행은 조회 전용이며 --apply --confirm=erp_db가 필요합니다.
 * - 기존 테스트 메시지와 원본 업무 데이터는 삭제하지 않습니다.
 * - ERP → IF_HUB 실제 송신은 수행하지 않습니다.
 * - 성공한 초기 적재는 동일 작업 코드로 다시 실행하지 않습니다.
 * - 분리된 DB의 수동 복구/재초기화는 별도 운영 정책으로 처리합니다.
 */
const JOB_CODE = "ERP_INTERFACE_INITIAL_LOAD";
const DEFINITIONS = [
    "DEPARTMENT_SEND",
    "EMPLOYEE_SEND",
    "USER_SEND",
    "PERMISSION_SEND",
] as const;

type Counts = {
    departments: number;
    employees: number;
    users: number;
    permissions: number;
};

type PreparedMessage = {
    interface_id: bigint;
    message_id: string;
};

/**
 * 기존 송신 모듈이 작성한 PREPARE 이력에 배치 실행 ID를 연결합니다.
 *
 * 업무 이벤트로 생성된 다른 이력은 변경하지 않습니다.
 * 동일 메시지에 PREPARE 이력이 정확히 한 개여야 합니다.
 */
async function linkPrepareHistory(
    tx: Prisma.TransactionClient,
    message: PreparedMessage,
    historyId: bigint
): Promise<void> {
    const result = await tx.interface_histories.updateMany({
        where: {
            interface_id: message.interface_id,
            message_id: message.message_id,
            process_type_code: INTERFACE_PROCESS_TYPE.PREPARE,
            process_status_code: INTERFACE_STATUS.PENDING,
            batch_history_id: null,
        },
        data: {
            batch_history_id: historyId,
        },
    });

    if (result.count !== 1) {
        throw new Error("초기 적재 PREPARE 이력 연결 건수가 일치하지 않습니다.");
    }
}

/**
 * 로컬 개발 DB에서만 실행하도록 대상 DB를 확인합니다.
 * 실제 접속 DB의 이름도 SELECT DATABASE()로 검증합니다.
 */
async function verifyDatabase(): Promise<void> {
    if (
        process.env.NODE_ENV === "production" ||
        process.env.DB_NAME !== "erp_db" ||
        !["localhost", "127.0.0.1", "::1"].includes(
            process.env.DB_HOST ?? ""
        )
    ) {
        throw new Error("로컬 개발용 erp_db 환경에서만 실행할 수 있습니다.");
    }

    const rows = await prisma.$queryRaw<{ database_name: string | null }[]>
        `SELECT DATABASE() AS database_name`;

    if (rows[0]?.database_name !== "erp_db") {
        throw new Error("실제 연결된 데이터베이스가 erp_db가 아닙니다.");
    }
}

/**
 * 미리보기는 원본과 현재 송신 건수, 기존 성공 기록만 조회합니다.
 * 실제 적용 시에는 트랜잭션 내부에서 원본을 다시 읽습니다.
 */
async function preview(): Promise<void> {
    console.table({
        departments: {
            source: await prisma.departments.count(),
            queued: await prisma.if_send_departments.count(),
        },
        employees: {
            source: await prisma.employees.count(),
            queued: await prisma.if_send_employees.count(),
        },
        users: {
            source: await prisma.users.count(),
            queued: await prisma.if_send_users.count(),
        },
        permissions: {
            source: await prisma.users.count(),
            queued: await prisma.if_send_permissions.count(),
        },
    });

    for (const key of DEFINITIONS) {
        const definition = await getInterfaceDefinition(key);

        console.log(definition.interface_code, definition.use_yn);
    }

    const job = await prisma.batch_jobs.findUnique({
        where: { job_code: JOB_CODE },
        select: { batch_job_id: true },
    });

    const completed = job
        ? await prisma.batch_job_histories.findFirst({
            where: {
                batch_job_id: job.batch_job_id,
                execution_status_code: "SUCCESS",
            },
            select: { history_id: true, success_count: true },
        })
        : null;

    console.log(
        "초기 적재 성공 이력:",
        completed ? String(completed.history_id) : "없음"
    );
}

/**
 * 한 번의 수동 초기 적재를 단일 트랜잭션으로 실행합니다.
 *
 * JOB과 SUCCESS 이력도 송신 메시지와 한 트랜잭션에서 커밋합니다.
 * 중간 오류 시 이번 작업의 JOB/이력/송신 행을 함께 롤백합니다.
 * 반복 실행은 SUCCESS 이력을 검사하고 아무 메시지도 만들지 않습니다.
 */
async function initialize() {
    return prisma.$transaction(async (tx) => {
        // 기존 역할·계정 권한 변경 서비스와 동일 잠금 정책을 사용합니다.
        // 초기 적재 시에는 ERP 서버/업무 워커를 중지해야 합니다.
        await lockAdminRole(tx);

        // 기존 초기 적재 성공 여부를 먼저 확인합니다.
        const existingJob = await tx.batch_jobs.findUnique({
            where: { job_code: JOB_CODE },
        });

        if (existingJob) {
            const completed = await tx.batch_job_histories.findFirst({
                where: {
                    batch_job_id: existingJob.batch_job_id,
                    execution_status_code: "SUCCESS",
                },
                select: { history_id: true },
            });

            if (completed) {
                return {
                    status: "ALREADY_COMPLETED" as const,
                    historyId: completed.history_id,
                };
            }

            // 동일 코드가 수동으로 등록되었거나 관리 중이라면
            // 정의를 덮어쓰지 않고 운영자가 확인하도록 중단합니다.
            throw new Error(
                "초기 적재 JOB이 이미 존재하지만 성공 이력이 없습니다. " +
                "기존 JOB과 이력을 먼저 확인하세요."
            );
        }

        // 실제 송신 배치가 활성화되기 전에만 초기 스냅샷을 생성합니다.
        for (const key of DEFINITIONS) {
            const definition = await getInterfaceDefinition(key, tx);

            if (definition.use_yn !== "N") {
                throw new Error("송신 정의를 비활성 상태로 유지해야 합니다.");
            }
        }

        // 부서/사원/사용자 순서 및 권한 스냅샷을 한 tx에서 조회합니다.
        // 사용 중인 데이터뿐 아니라 모든 원본 상태를 보존합니다.
        const departments = await tx.departments.findMany({
            select: {
                department_id: true,
                department_code: true,
                department_name: true,
                is_system_mgr: true,
                use_yn: true,
                create_dt: true,
                update_dt: true,
            },
            orderBy: { department_id: "asc" },
        });

        const employees = await tx.employees.findMany({
            select: {
                employee_id: true,
                employee_number: true,
                employee_name: true,
                department_id: true,
                email: true,
                employment_status: true,
                create_dt: true,
                update_dt: true,
            },
            orderBy: { employee_id: "asc" },
        });

        const users = await tx.users.findMany({
            select: {
                user_id: true,
                employee_id: true,
                login_id: true,
                is_active: true,
                create_dt: true,
                update_dt: true,
            },
            orderBy: { user_id: "asc" },
        });

        const permissions = await capturePermissionSnapshots(tx, {});

        if (
            permissions.length !== users.length ||
            permissions.some((item, i) => item.user_id !== users[i].user_id)
        ) {
            throw new Error("사용자와 권한 스냅샷 대상이 일치하지 않습니다.");
        }

        const counts: Counts = {
            departments: departments.length,
            employees: employees.length,
            users: users.length,
            permissions: permissions.length,
        };

        const totalCount = Object.values(counts).reduce(
            (sum, count) => sum + count,
            0
        );

        // 일회성 수동 업무 배치로 기록하며 스케줄러는 활성화하지 않습니다.
        // 감사 작업자 ID는 인증된 사용자가 없는 CLI이므로 NULL입니다.
        const startedAt = new Date();

        const job = await tx.batch_jobs.create({
            data: {
                job_code: JOB_CODE,
                job_name: "ERP 인터페이스 초기 데이터 적재",
                job_type_code: "BUSINESS",
                job_description: "부서·사원·사용자·권한 초기 송신 스냅샷 생성",
                cron_expression: null,
                max_retry_count: 0,
                timeout_seconds: 120,
                use_yn: "N",
            },
        });

        const history = await tx.batch_job_histories.create({
            data: {
                batch_job_id: job.batch_job_id,
                execution_type_code: "MANUAL",
                execution_status_code: "RUNNING",
                start_dt: startedAt,
                total_count: totalCount,
                success_count: 0,
                failure_count: 0,
                skip_count: 0,
                retry_count: 0,
            },
        });

        // 1. 부서 초기 송신 준비
        for (const department of departments) {
            const message = await prepareDepartmentMessage(
                tx, department, INTERFACE_OPERATION.UPSERT
            );
            await linkPrepareHistory(tx, message, history.history_id);
        }

        // 2. 사원 초기 송신 준비
        // 재직/휴직/퇴사 여부는 기존 사원 모듈의 정책을 그대로 적용합니다.
        for (const employee of employees) {
            const message = await prepareEmployeeMessage(
                tx, employee, INTERFACE_OPERATION.UPSERT
            );
            await linkPrepareHistory(tx, message, history.history_id);
        }

        // 3. 사용자 계정 초기 송신 준비
        // 비밀번호·해시·잠금 정보는 읽거나 전송하지 않습니다.
        for (const user of users) {
            const message = await prepareUserMessage(
                tx,
                {
                    user_id: user.user_id,
                    employee_id: user.employee_id,
                    login_id: user.login_id,
                    is_active: user.is_active,
                    source_update_dt: user.update_dt ?? user.create_dt,
                },
                INTERFACE_OPERATION.UPSERT
            );
            await linkPrepareHistory(tx, message, history.history_id);
        }

        // 4. 권한 초기 송신 준비
        // 세 권한의 원본 상태가 모두 N이어도 사용자별로 한 건을 생성합니다.
        for (const permission of permissions) {
            const message = await prepareBaselinePermissionMessage(
                tx, permission, startedAt
            );
            await linkPrepareHistory(tx, message, history.history_id);
        }

        // 전체 데이터 준비에 성공한 경우에만 완료 상태를 기록합니다.
        // 여기서 SUCCESS는 ERP 내부 준비 성공이며 ITSM 반영 완료가 아닙니다.
        const endedAt = new Date();

        await tx.batch_job_histories.update({
            where: { history_id: history.history_id },
            data: {
                execution_status_code: "SUCCESS",
                success_count: totalCount,
                end_dt: endedAt,
            },
        });

        await tx.batch_jobs.update({
            where: { batch_job_id: job.batch_job_id },
            data: {
                last_run_dt: endedAt,
                update_dt: endedAt,
            },
        });

        return {
            status: "SUCCESS" as const,
            historyId: history.history_id,
            totalCount,
            counts,
        };
    }, {
        isolationLevel: "Serializable",
        maxWait: 10_000,
        timeout: 120_000,
    });
}

async function main(): Promise<void> {
    try {
        await verifyDatabase();
        await preview();

        // 기본 실행에서는 데이터 변경을 하지 않습니다.
        if (!process.argv.includes("--apply")) {
            console.log("미리보기 완료: 변경 없음.");
            return;
        }

        if (!process.argv.includes("--confirm=erp_db")) {
            throw new Error("--confirm=erp_db 옵션이 필요합니다.");
        }

        const result = await initialize();

        if (result.status === "ALREADY_COMPLETED") {
            console.log("이미 적재 완료: 신규 송신 메시지 0건.");
        } else {
            console.table(result.counts);
            console.log("초기 송신 준비 건수:", result.totalCount);
        }

        console.log("배치 이력 ID:", String(result.historyId));
    } catch (error) {
        console.error(
            error instanceof Error ? error.message : "초기 적재 오류"
        );
        process.exitCode = 1;
    } finally {
        await prisma.$disconnect();
    }
}

void main();
