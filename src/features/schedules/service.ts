import { prisma } from "@/lib/database/prisma";
import { Prisma } from "@/generated/prisma/client";

import { lockAdminRole } from "@/lib/database/db-lock";

import {
    getEffectivePermissions,
} from "@/features/permissions/effective/service";

import type {
    PermissionCheckResult,
} from "@/lib/permissions/api-permission";

import {
    SCHEDULE_TYPES,
    SCHEDULE_TYPE_LABELS,
    type Schedule,
    type ScheduleAccess,
    type ScheduleType,
    type ScheduleInput,
    type ScheduleQuery,
    type ScheduleListItem,
    type ScheduleDetailItem,
} from "@/features/schedules/types";

import {
    SCHEDULE_MENU_CODE,
    SCHEDULE_PERMISSION_CODES,
    getSchedulePermissionCode,
} from "@/features/schedules/schedule-policy";

import {
    isValidScheduleType,
    isValidScheduleColor,
} from "@/features/schedules/validation";

import type {
    ScheduleScopeOption,
} from "@/features/schedules/schedule-form";

import {
    publishScheduleChangedEvent,
} from "@/lib/events/event-bus";

import type {
    ErpEventTarget,
} from "@/lib/events/types";


/**
 * 일정 관리 서비스 오류
 */
export class ScheduleServiceError extends Error {

    constructor(
        public readonly code: string,
        public readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = "ScheduleServiceError";
    }
}


/**
 * 공통 API 인증을 통과한 사용자 정보
 */
type AuthenticatedUser = Extract<
    PermissionCheckResult,
    { success: true }
>["user"];


/**
 * 일정 관리 서버 작업 사용자
 */
interface ScheduleActor {
    employeeId: number;
    departmentId: number | null;
    departmentName: string | null;
    permissions: ReadonlySet<string>;
}


/**
 * 일정 DB 조회 결과
 *
 * 날짜 컬럼은 Prisma DateTime 반환 타입을 사용한다.
 */
type ScheduleRow = Omit<
    Schedule,
    | "schedule_type"
    | "color_code"
    | "start_dt"
    | "end_dt"
    | "create_dt"
    | "update_dt"
> & {
    schedule_type: string;
    color_code: string;

    start_dt: Date;
    end_dt: Date;
    create_dt: Date;
    update_dt: Date | null;
};


/**
 * 일정 조회 및 관리 작업 사용자 검증
 *
 * - 사용자 계정 활성 상태
 * - 인증 버전
 * - 강제 비밀번호 변경 상태
 * - 현재 소속 부서
 * - 유효 메뉴 및 상세 권한
 */
async function getScheduleActor(
    tx: Prisma.TransactionClient,
    authenticatedUser: AuthenticatedUser,
): Promise<ScheduleActor> {

    const user = await tx.users.findUnique({
        where: {
            user_id: authenticatedUser.userId,
        },
        select: {
            employee_id: true,
            login_id: true,
            is_active: true,
            auth_version: true,
            password_change_required: true,

            employees: {
                select: {
                    department_id: true,

                    departments: {
                        select: {
                            department_name: true,
                            use_yn: true,
                        },
                    },
                },
            },
        },
    });

    if (
        !user ||
        !user.is_active ||
        user.password_change_required ||
        user.employee_id !== authenticatedUser.employeeId ||
        user.login_id !== authenticatedUser.loginId ||
        user.auth_version !== authenticatedUser.authVersion ||
        authenticatedUser.expiresAt <= Date.now()
    ) {
        throw new ScheduleServiceError(
            "SCHEDULE_UNAUTHORIZED",
            401,
            "로그인이 필요합니다.",
        );
    }

    const effectivePermissions =
        await getEffectivePermissions(
            authenticatedUser.userId,
            tx,
        );

    const permissions = new Set(
        effectivePermissions.permissions,
    );

    if (
        !effectivePermissions.menus.includes(
            SCHEDULE_MENU_CODE,
        ) ||
        !permissions.has(
            SCHEDULE_PERMISSION_CODES.ACCESS,
        )
    ) {
        throw new ScheduleServiceError(
            "SCHEDULE_FORBIDDEN",
            403,
            "일정 관리 접근 권한이 없습니다.",
        );
    }

    const department = user.employees.departments;

    const isActiveDepartment =
        department.use_yn === "Y";

    return {
        employeeId: user.employee_id,

        departmentId: isActiveDepartment
            ? user.employees.department_id
            : null,

        departmentName: isActiveDepartment
            ? department.department_name
            : null,

        permissions,
    };
}


/**
 * 조회 가능한 일정 조건
 *
 * ADMIN도 개인 및 부서 일정 조회 범위를
 * 별도로 우회하지 않는다.
 */
function getVisibleScheduleWhere(
    actor: ScheduleActor,
): Prisma.schedulesWhereInput {

    const conditions: Prisma.schedulesWhereInput[] = [
        {
            schedule_type: SCHEDULE_TYPES.PERSONAL,
            employee_id: actor.employeeId,
            department_id: null,
        },
        {
            schedule_type: SCHEDULE_TYPES.COMPANY,
            department_id: null,
        },
    ];

    if (actor.departmentId !== null) {
        conditions.push({
            schedule_type: SCHEDULE_TYPES.DEPARTMENT,
            department_id: actor.departmentId,
        });
    }

    return {
        OR: conditions,
    };
}


/**
 * 일정 구분별 관리 권한 확인
 */
function hasScheduleManagement(
    actor: ScheduleActor,
    scheduleType: ScheduleType,
): boolean {

    return actor.permissions.has(
        getSchedulePermissionCode(scheduleType),
    );
}

/**
 * 일정 등록자 본인 여부 확인
 *
 * 일정의 공유 범위와 관계없이
 * 수정 및 삭제는 등록자 본인만 가능하다.
 */
function isScheduleOwner(
    actor: ScheduleActor,
    schedule: Schedule,
): boolean {
    return actor.employeeId === schedule.employee_id;
}

/**
 * 일정 등록자 본인 여부 검증
 */
function requireScheduleOwner(
    actor: ScheduleActor,
    schedule: Schedule,
): void {

    if (!isScheduleOwner(actor, schedule)) {
        throw new ScheduleServiceError(
            "SCHEDULE_OWNER_FORBIDDEN",
            403,
            "본인이 등록한 일정만 수정하거나 삭제할 수 있습니다.",
        );
    }
}

/**
 * 일정 수정 및 삭제 가능 여부
 *
 * 일정 등록자 본인이면서
 * 해당 일정의 관리 권한을 보유해야 한다.
 */
function getScheduleAccess(
    actor: ScheduleActor,
    schedule: Schedule,
): ScheduleAccess {

    const canManage =
        isScheduleOwner(actor, schedule) &&
        hasScheduleManagement(
            actor,
            schedule.schedule_type,
        );

    return {
        can_update: canManage,
        can_delete: canManage,
    };
}


/**
 * 현재 등록할 수 있는 일정 구분
 */
function getCreateScopes(
    actor: ScheduleActor,
): ScheduleScopeOption[] {

    const scopes: ScheduleScopeOption[] = [];

    if (
        hasScheduleManagement(
            actor,
            SCHEDULE_TYPES.PERSONAL,
        )
    ) {
        scopes.push({
            schedule_type: SCHEDULE_TYPES.PERSONAL,
            department_id: null,
            label: SCHEDULE_TYPE_LABELS.PERSONAL,
        });
    }

    if (
        actor.departmentId !== null &&
        actor.departmentName !== null &&
        hasScheduleManagement(
            actor,
            SCHEDULE_TYPES.DEPARTMENT,
        )
    ) {
        scopes.push({
            schedule_type: SCHEDULE_TYPES.DEPARTMENT,
            department_id: actor.departmentId,
            label:
                `${SCHEDULE_TYPE_LABELS.DEPARTMENT} (${actor.departmentName})`,
        });
    }

    if (
        hasScheduleManagement(
            actor,
            SCHEDULE_TYPES.COMPANY,
        )
    ) {
        scopes.push({
            schedule_type: SCHEDULE_TYPES.COMPANY,
            department_id: null,
            label: SCHEDULE_TYPE_LABELS.COMPANY,
        });
    }

    return scopes;
}


/**
 * 일정 관리 권한 검증
 */
function requireScheduleManagement(
    actor: ScheduleActor,
    scheduleType: ScheduleType,
): void {

    if (
        !hasScheduleManagement(
            actor,
            scheduleType,
        )
    ) {
        throw new ScheduleServiceError(
            "SCHEDULE_FORBIDDEN",
            403,
            "해당 일정의 관리 권한이 없습니다.",
        );
    }
}


/**
 * 일정 등록 대상 부서 검증
 *
 * 타 부서에 대한 임의 일정 등록을 방지한다.
 */
function validateCreateScope(
    actor: ScheduleActor,
    input: ScheduleInput,
): void {

    requireScheduleManagement(
        actor,
        input.schedule_type,
    );

    if (
        input.schedule_type ===
        SCHEDULE_TYPES.DEPARTMENT
    ) {
        if (
            actor.departmentId === null ||
            input.department_id !== actor.departmentId
        ) {
            throw new ScheduleServiceError(
                "SCHEDULE_SCOPE_FORBIDDEN",
                403,
                "본인 소속 부서에만 일정을 등록할 수 있습니다.",
            );
        }
    } else if (input.department_id !== null) {
        throw new ScheduleServiceError(
            "SCHEDULE_INVALID_DEPARTMENT",
            400,
            "해당 일정에는 대상 부서를 지정할 수 없습니다.",
        );
    }
}


/**
 * Prisma 조회 데이터를 응답용 일정 정보로 변환
 */
function toSchedule(
    row: ScheduleRow,
): Schedule {

    if (
        !isValidScheduleType(row.schedule_type) ||
        !isValidScheduleColor(row.color_code)
    ) {
        throw new Error(
            "올바르지 않은 일정 데이터가 저장되어 있습니다.",
        );
    }

    return {
        ...row,

        schedule_type: row.schedule_type,
        color_code: row.color_code,

        start_dt: row.start_dt.toISOString(),
        end_dt: row.end_dt.toISOString(),

        create_dt: row.create_dt.toISOString(),
        update_dt:
            row.update_dt?.toISOString() ?? null,
    };
}


/**
 * 일정 응답에 필요한 사원명 및 부서명 일괄 조회
 *
 * Prisma 관계 필드 명칭에 의존하지 않도록
 * 필요한 참조 데이터를 별도로 조회한다.
 */
async function getScheduleReferences(
    tx: Prisma.TransactionClient,
    schedules: readonly ScheduleRow[],
) {

    const employeeIds = [
        ...new Set(
            schedules.flatMap(schedule => [
                schedule.employee_id,
                schedule.create_user,
                schedule.update_user,
            ]).filter(
                (id): id is number => id !== null,
            ),
        ),
    ];

    const departmentIds = [
        ...new Set(
            schedules.map(
                schedule => schedule.department_id,
            ).filter(
                (id): id is number => id !== null,
            ),
        ),
    ];

    const employees = employeeIds.length
        ? await tx.employees.findMany({
            where: {
                employee_id: {
                    in: employeeIds,
                },
            },
            select: {
                employee_id: true,
                employee_name: true,
            },
        })
        : [];

    const departments = departmentIds.length
        ? await tx.departments.findMany({
            where: {
                department_id: {
                    in: departmentIds,
                },
            },
            select: {
                department_id: true,
                department_name: true,
            },
        })
        : [];

    return {
        employeeNames: new Map(
            employees.map(employee => [
                employee.employee_id,
                employee.employee_name,
            ]),
        ),

        departmentNames: new Map(
            departments.map(department => [
                department.department_id,
                department.department_name,
            ]),
        ),
    };
}


/**
 * 일정 목록 응답 변환
 */
function toScheduleListItem(
    row: ScheduleRow,
    actor: ScheduleActor,
    references: Awaited<
        ReturnType<typeof getScheduleReferences>
    >,
): ScheduleListItem {

    const schedule = toSchedule(row);

    return {
        ...schedule,

        employee_name:
            references.employeeNames.get(
                schedule.employee_id,
            ) ?? "",

        department_name:
            schedule.department_id !== null
                ? references.departmentNames.get(
                schedule.department_id,
            ) ?? null
                : null,

        access: getScheduleAccess(
            actor,
            schedule,
        ),
    };
}


/**
 * 일정 상세 응답 변환
 */
async function toScheduleDetailItem(
    tx: Prisma.TransactionClient,
    row: ScheduleRow,
    actor: ScheduleActor,
): Promise<ScheduleDetailItem> {

    const references =
        await getScheduleReferences(tx, [row]);

    const schedule = toScheduleListItem(
        row,
        actor,
        references,
    );

    return {
        ...schedule,

        create_user_name:
            schedule.create_user !== null
                ? references.employeeNames.get(
                schedule.create_user,
            ) ?? null
                : null,

        update_user_name:
            schedule.update_user !== null
                ? references.employeeNames.get(
                schedule.update_user,
            ) ?? null
                : null,
    };
}


/**
 * 접근 가능한 일정 단건 조회
 *
 * 존재하지 않는 일정과 접근할 수 없는 일정은
 * 동일하게 404로 처리한다.
 */
async function findVisibleSchedule(
    tx: Prisma.TransactionClient,
    actor: ScheduleActor,
    scheduleId: number,
) {

    const schedule =
        await tx.schedules.findFirst({
            where: {
                schedule_id: scheduleId,
                ...getVisibleScheduleWhere(actor),
            },
        });

    if (!schedule) {
        throw new ScheduleServiceError(
            "SCHEDULE_NOT_FOUND",
            404,
            "조회할 수 없는 일정입니다.",
        );
    }

    return schedule;
}

/**
 * 일정 변경 이벤트 전달 대상 조회
 *
 * - 개인 일정: 본인
 * - 부서 일정: 해당 부서의 활성 사용자
 * - 전사 일정: 전체 사용자
 */
async function getScheduleChangeTarget(
    tx: Prisma.TransactionClient,
    userId: number,
    schedule: Pick<
        Schedule,
        "schedule_type" | "department_id"
    >,
): Promise<ErpEventTarget> {

    switch (schedule.schedule_type) {

        case SCHEDULE_TYPES.PERSONAL:

            return {
                scope: "USERS",
                userIds: [userId],
            };

        case SCHEDULE_TYPES.DEPARTMENT: {

            if (schedule.department_id === null) {
                return {
                    scope: "USERS",
                    userIds: [],
                };
            }

            const users = await tx.users.findMany({
                where: {
                    is_active: true,

                    employees: {
                        department_id:
                        schedule.department_id,
                    },
                },
                select: {
                    user_id: true,
                },
            });

            return {
                scope: "USERS",
                userIds: users.map(
                    user => user.user_id,
                ),
            };
        }

        case SCHEDULE_TYPES.COMPANY:

            return {
                scope: "ALL",
            };
    }
}

/**
 * 일정 목록 조회
 *
 * 조회 구간과 일정 구간이 겹치는 데이터 조회
 *
 * 일정 시작 < 조회 종료
 * 일정 종료 > 조회 시작
 */
export async function getSchedules(
    authenticatedUser: AuthenticatedUser,
    query: ScheduleQuery,
): Promise<{
    schedules: ScheduleListItem[];
    createScopes: ScheduleScopeOption[];
}> {

    return prisma.$transaction(async tx => {

        const actor = await getScheduleActor(
            tx,
            authenticatedUser,
        );

        const schedules = await tx.schedules.findMany({
            where: {
                AND: [
                    getVisibleScheduleWhere(actor),

                    {
                        start_dt: {
                            lt: new Date(query.end_dt),
                        },

                        end_dt: {
                            gt: new Date(query.start_dt),
                        },
                    },

                    ...(query.schedule_types !== undefined
                        ? [{
                            schedule_type: {
                                in: query.schedule_types,
                            },
                        }]
                        : []),
                ],
            },

            orderBy: [
                {
                    start_dt: "asc",
                },
                {
                    schedule_id: "asc",
                },
            ],
        });

        const references =
            await getScheduleReferences(
                tx,
                schedules,
            );

        return {
            schedules: schedules.map(
                schedule => toScheduleListItem(
                    schedule,
                    actor,
                    references,
                ),
            ),

            createScopes:
                getCreateScopes(actor),
        };
    });
}


/**
 * 일정 상세 조회
 */
export async function getScheduleDetail(
    authenticatedUser: AuthenticatedUser,
    scheduleId: number,
): Promise<ScheduleDetailItem> {

    return prisma.$transaction(async tx => {

        const actor = await getScheduleActor(
            tx,
            authenticatedUser,
        );

        const schedule = await findVisibleSchedule(
            tx,
            actor,
            scheduleId,
        );

        return toScheduleDetailItem(
            tx,
            schedule,
            actor,
        );
    });
}


/**
 * 일정 등록
 *
 * 일정 등록자와 감사 컬럼은 인증된 사원 ID 사용
 */
export async function createSchedule(
    authenticatedUser: AuthenticatedUser,
    input: ScheduleInput,
): Promise<ScheduleDetailItem> {

    const result = await prisma.$transaction(async tx => {

        await lockAdminRole(tx);

        const actor = await getScheduleActor(
            tx,
            authenticatedUser,
        );

        validateCreateScope(actor, input);

        const schedule = await tx.schedules.create({
            data: {
                employee_id: actor.employeeId,

                department_id:
                    input.schedule_type ===
                    SCHEDULE_TYPES.DEPARTMENT
                        ? actor.departmentId
                        : null,

                schedule_type: input.schedule_type,
                schedule_title: input.schedule_title,

                start_dt: new Date(input.start_dt),
                end_dt: new Date(input.end_dt),
                is_all_day: input.is_all_day,
                location: input.location,
                description: input.description,
                color_code: input.color_code,

                create_user: actor.employeeId,
            },
        });

        const detail = await toScheduleDetailItem(
            tx,
            schedule,
            actor,
        );

        const target = await getScheduleChangeTarget(
            tx,
            authenticatedUser.userId,
            detail,
        );

        return {
            schedule: detail,
            target,
        };
    });

    /**
     * DB 트랜잭션 커밋 이후 일정 변경 이벤트 발행
     */
    await publishScheduleChangedEvent(
        result.target,
    );

    return result.schedule;
}


/**
 * 일정 수정
 *
 * 최초 등록한 일정 구분 및 대상 부서는 유지한다.
 * 일정 등록자 본인만 수정할 수 있다.
 */
export async function updateSchedule(
    authenticatedUser: AuthenticatedUser,
    scheduleId: number,
    input: ScheduleInput,
): Promise<ScheduleDetailItem> {

    const result = await prisma.$transaction(async tx => {

        await lockAdminRole(tx);

        const actor = await getScheduleActor(
            tx,
            authenticatedUser,
        );

        const current = await findVisibleSchedule(
            tx,
            actor,
            scheduleId,
        );

        const schedule = toSchedule(current);

        requireScheduleOwner(actor, schedule);

        requireScheduleManagement(
            actor,
            schedule.schedule_type,
        );

        if (
            schedule.schedule_type !== input.schedule_type ||
            schedule.department_id !== input.department_id
        ) {
            throw new ScheduleServiceError(
                "SCHEDULE_SCOPE_IMMUTABLE",
                400,
                "일정 구분 및 대상 부서는 변경할 수 없습니다.",
            );
        }

        const updated = await tx.schedules.update({
            where: {
                schedule_id: scheduleId,
            },

            data: {
                schedule_title: input.schedule_title,
                start_dt: new Date(input.start_dt),
                end_dt: new Date(input.end_dt),
                is_all_day: input.is_all_day,
                location: input.location,
                description: input.description,
                color_code: input.color_code,

                update_user: actor.employeeId,
                update_dt: new Date(),
            },
        });

        const detail = await toScheduleDetailItem(
            tx,
            updated,
            actor,
        );

        const target = await getScheduleChangeTarget(
            tx,
            authenticatedUser.userId,
            detail,
        );

        return {
            schedule: detail,
            target,
        };
    });

    /**
     * DB 트랜잭션 커밋 이후 일정 변경 이벤트 발행
     */
    await publishScheduleChangedEvent(
        result.target,
    );

    return result.schedule;
}

/**
 * 일정 삭제
 *
 * 일정 등록자 본인만 삭제할 수 있다.
 */
export async function deleteSchedule(
    authenticatedUser: AuthenticatedUser,
    scheduleId: number,
): Promise<void> {

    const target = await prisma.$transaction(async tx => {

        await lockAdminRole(tx);

        const actor = await getScheduleActor(
            tx,
            authenticatedUser,
        );

        const current = await findVisibleSchedule(
            tx,
            actor,
            scheduleId,
        );

        const schedule = toSchedule(current);

        requireScheduleOwner(actor, schedule);

        requireScheduleManagement(
            actor,
            schedule.schedule_type,
        );

        /**
         * 삭제 전 일정의 공유 범위를 기준으로
         * 이벤트 전달 대상 조회
         */
        const eventTarget = await getScheduleChangeTarget(
            tx,
            authenticatedUser.userId,
            schedule,
        );

        await tx.schedules.delete({
            where: {
                schedule_id: scheduleId,
            },
        });

        return eventTarget;
    });

    /**
     * DB 트랜잭션 커밋 이후 일정 변경 이벤트 발행
     */
    await publishScheduleChangedEvent(target);
}