import {
    areActiveBuiltinCodes,
} from "@/features/common-codes/service";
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
    type ScheduleRecurrence,
    type ScheduleRecurrenceException,
    type ScheduleAttendeeOption,
    type ScheduleAttendee,
    type ScheduleAttendeeStatus,
    type ScheduleAttendeeResponse,
    SCHEDULE_RECURRENCE_EXCEPTION_TYPES,
    SCHEDULE_ATTENDEE_STATUSES,
} from "@/features/schedules/types";

import {
    SCHEDULE_MENU_CODE,
    SCHEDULE_PERMISSION_CODES,
    getSchedulePermissionCode,
} from "@/features/schedules/schedule-policy";

import {
    isValidScheduleType,
    isValidScheduleColor,
    validateScheduleRecurrence,
} from "@/features/schedules/validation";

import {
    isScheduleOccurrenceStart,
} from "@/features/schedules/recurrence-utils";
import {
    getScheduleOccurrencesWithExceptions,
} from "@/features/schedules/recurrence-exceptions";

import type {
    ScheduleScopeOption,
} from "@/features/schedules/schedule-form";

import {
    publishScheduleChangedEvent,
} from "@/lib/events/event-bus";

import type {
    ErpEventTarget,
} from "@/lib/events/types";

import {
    getScheduleRecurrence,
    createScheduleRecurrence,
    toScheduleRecurrence,
    toScheduleRecurrenceData,
} from "@/features/schedules/recurrence-service";

import {
    lockScheduleForReminder,
    getScheduleReminderMinutes,
    saveScheduleReminderInTransaction,
    syncScheduleReminderJobsInTransaction,
    cancelScheduleReminderJobsInTransaction,
    replaceScheduleOccurrenceReminderInTransaction,
} from "@/features/schedules/reminder-service";

import {
    getScheduleAttendeeChanges,
    hasScheduleNotificationChanges,
} from "@/features/schedules/notification-utils";

import {
    hasScheduleNotificationAccess,
    resolveScheduleNotificationRecipients,
    getScheduleNotificationUserIds,
    getScheduleNotificationAttendeeIds,
    createScheduleNotificationInTransaction,
    publishScheduleNotifications,
} from "@/features/schedules/notification-service";

import type {
    CreatedNotificationResult,
} from "@/features/notifications/types";

import { withServiceLogging } from "@/lib/logging/service-logger";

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
    originalStartDt?: string,
): Promise<ScheduleDetailItem> {

    const references =
        await getScheduleReferences(tx, [row]);

    const schedule = toScheduleListItem(
        row,
        actor,
        references,
    );

    const recurrence = await getScheduleRecurrence(
        tx,
        row.schedule_id,
        row.start_dt,
    );

    const reminderMinutes = await getScheduleReminderMinutes(
        tx,
        row.schedule_id
    );

    const occurrence = originalStartDt
        ? await getOccurrenceFields(tx, schedule, recurrence, originalStartDt)
        : undefined;
    const attendees = await getScheduleAttendees(
        tx, actor, schedule, recurrence, originalStartDt,
    );
    const self = attendees.find((item) => item.is_self);

    return {
        ...schedule,
        ...occurrence,
        recurrence,
        reminder_minutes: reminderMinutes,
        attendee_ids: attendees.map((item) => item.employee_id),
        attendees,
        can_respond: Boolean(self && (!recurrence || originalStartDt)),
        my_response_status: self?.response_status ?? undefined,
        ...(occurrence ? {
            series: {
                schedule_type: schedule.schedule_type,
                department_id: schedule.department_id,
                schedule_title: schedule.schedule_title,
                start_dt: schedule.start_dt,
                end_dt: schedule.end_dt,
                is_all_day: schedule.is_all_day,
                location: schedule.location,
                description: schedule.description,
                color_code: schedule.color_code,
                recurrence,
                reminder_minutes: reminderMinutes,
                attendee_ids: attendees.map((item) => item.employee_id),
            },
        } : {}),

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
async function getSchedules(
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
                        OR: [
                            {
                                schedule_recurrences: { is: null },
                                start_dt: { lt: new Date(query.end_dt) },
                                end_dt: { gt: new Date(query.start_dt) },
                            },
                            {
                                schedule_recurrences: { isNot: null },
                                OR: [
                                    { start_dt: { lt: new Date(query.end_dt) } },
                                    {
                                        schedule_recurrences: {
                                            is: {
                                                schedule_recurrence_exceptions: {
                                                    some: {
                                                        exception_type: SCHEDULE_RECURRENCE_EXCEPTION_TYPES.MODIFIED,
                                                        override_start_dt: { lt: new Date(query.end_dt) },
                                                        override_end_dt: { gt: new Date(query.start_dt) },
                                                    },
                                                },
                                            },
                                        },
                                    },
                                ],
                            },
                        ],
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

            include: {
                schedule_recurrences: {
                    include: { schedule_recurrence_exceptions: true },
                },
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
            schedules: schedules.flatMap((row): ScheduleListItem[] => {
                const { schedule_recurrences: recurrenceRow, ...base } = row;
                const item = toScheduleListItem(base, actor, references);
                if (!recurrenceRow) {
                    return [item];
                }
                const recurrence = toScheduleRecurrence(recurrenceRow, base.start_dt);
                const exceptions = recurrenceRow.schedule_recurrence_exceptions.map(toScheduleException);
                return getScheduleOccurrencesWithExceptions(
                    item, recurrence, exceptions, query,
                ).map(occurrence => ({
                    ...item,
                    ...occurrence,
                }));
            }).sort((a, b) =>
                a.start_dt.localeCompare(b.start_dt) ||
                a.schedule_id - b.schedule_id ||
                (a.original_start_dt ?? "").localeCompare(b.original_start_dt ?? "")
            ),

            createScopes:
                getCreateScopes(actor),
        };
    });
}


/**
 * 일정 상세 조회
 */
async function getScheduleDetail(
    authenticatedUser: AuthenticatedUser,
    scheduleId: number,
    originalStartDt?: string,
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
            originalStartDt,
        );
    });
}


/**
 * 일정 저장 공통코드 검증
 *
 * - 일정 구분, 색상 및 반복 규칙 코드 일괄 검증
 * - 반복 안 함, 격주 등 화면 전용 선택값은 저장 규칙으로 변환된 후 검증
 * - 동일 저장 트랜잭션 내에서 활성 공통코드 확인
 */
async function validateScheduleCatalog(
    tx: Prisma.TransactionClient,
    input: ScheduleInput
): Promise<void> {

    // 일정 기본 정보에 포함된 공통코드
    const pairs: [string, string][] = [
        ["SCHEDULE_TYPE", input.schedule_type],
        ["SCHEDULE_COLOR", input.color_code],
    ];
    // 반복 규칙이 존재하는 경우 반복 주기, 종료 방식 및 요일 검증에 포함
    const recurrence = input.recurrence;
    if (recurrence) {
        pairs.push(
            ["SCHEDULE_RECURRENCE_FREQUENCY", recurrence.frequency],
            ["SCHEDULE_RECURRENCE_END_TYPE", recurrence.end_type]
        );

        for (const day of recurrence.repeat_weekdays ?? []) {
            pairs.push(["SCHEDULE_RECURRENCE_WEEKDAY", day]);
        }
    }
    if (
        !await areActiveBuiltinCodes(tx, pairs)
    ) {
        throw new ScheduleServiceError(
            "SCHEDULE_INVALID_CODE",
            400,
            "등록된 일정 공통코드를 확인해 주세요."
        );
    }
}

/**
 * 일정 등록
 *
 * 일정 등록자와 감사 컬럼은 인증된 사원 ID 사용
 */
async function createSchedule(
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
        // 저장할 일정의 공통코드 유효성 검증
        await validateScheduleCatalog(tx, input);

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

        /**
         * 반복 일정 규칙 등록
         */
        if (input.recurrence) {
            await createScheduleRecurrence(
                tx,
                schedule.schedule_id,
                input.recurrence,
                schedule.start_dt,
                actor.employeeId,
            );
        }

        const attendeeChanges = input.attendee_ids === undefined
            ? null
            : await replaceScheduleAttendees(
                tx,
                actor,
                toSchedule(schedule),
                input.attendee_ids
            );

        /**
         * 신규 참석자에게 즉시 참석 요청 알림 저장
         *
         * 일정 등록과 동일 트랜잭션에 저장하며
         * 부서 또는 전사 사용자 전체에게 발송하지 않습니다.
         */
        const invitation = await createScheduleNotificationInTransaction(
            tx,
            "INVITATION",
            toSchedule(schedule),
            input.recurrence ? "SERIES" : "SINGLE",
            attendeeChanges
                ? [...attendeeChanges.addedRecipients.values()]
                : [],
            actor.employeeId
        );

        /**
         * 알림 설정 및 최초 예약 작업 등록
         *
         * 일정, 반복 규칙, 참석자 및 예약 작업을 동일 트랜잭션에 저장합니다.
         * 알림 미설정 일정에는 설정 행과 예약 작업을 생성하지 않습니다.
         */
        if (input.reminder_minutes != null) {
            await saveScheduleReminderInTransaction(
                tx,
                schedule.schedule_id,
                input.reminder_minutes,
                actor.employeeId
            );

            await syncScheduleReminderJobsInTransaction(
                tx,
                toSchedule(schedule),
                input.recurrence ?? null,
                input.reminder_minutes,
                actor.employeeId
            );
        }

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
            notifications: [invitation],
        };
    }, { timeout: 30000 });

    /**
     * DB 트랜잭션 커밋 이후 일정 변경 이벤트 발행
     */
    await Promise.all([
        publishScheduleChangedEvent(result.target),
        publishScheduleNotifications(result.notifications),
    ]);

    return result.schedule;
}


/**
 * 일정 수정
 *
 * 최초 등록한 일정 구분 및 대상 부서는 유지한다.
 * 일정 등록자 본인만 수정할 수 있다.
 */
async function updateSchedule(
    authenticatedUser: AuthenticatedUser,
    scheduleId: number,
    input: ScheduleInput,
    originalStartDt?: string,
): Promise<ScheduleDetailItem> {

    const result = await prisma.$transaction(async tx => {

        await lockAdminRole(tx);

        const actor = await getScheduleActor(
            tx,
            authenticatedUser,
        );

        // 예약 작업 실행기와 동일한 순서로 원본 일정 행을 먼저 잠급니다.
        await lockScheduleForReminder(
            tx,
            scheduleId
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

        // 저장할 일정의 공통코드 유효성 검증
        await validateScheduleCatalog(tx, input);
        const currentRecurrence = await getScheduleRecurrence(
            tx, scheduleId, current.start_dt,
        );

        const currentReminderMinutes = await getScheduleReminderMinutes(
            tx,
            scheduleId
        );

        // 개별 회차 수정은 원본, 반복 규칙, 참석자 및 알림 설정을 변경하지 않는다.
        if (originalStartDt !== undefined) {
            if (
                input.recurrence != null ||
                input.attendee_ids !== undefined ||
                input.reminder_minutes !== undefined
            ) {
                throw new ScheduleServiceError("SCHEDULE_OCCURRENCE_SCOPE", 400,
                    "개별 회차에서는 반복 설정, 참석자 목록 및 알림 시간을 변경할 수 없습니다.");
            }
            const currentOccurrence = await getOccurrenceFields(
                tx, schedule, currentRecurrence, originalStartDt,
            );
            const originalDate = new Date(originalStartDt);
            // 특정 반복 회차 수정에 사용하는 예외 코드 검증
            if (
                !await areActiveBuiltinCodes(tx, [["SCHEDULE_EXCEPTION_TYPE", "MODIFIED"]])
            ) {
                throw new ScheduleServiceError(
                    "SCHEDULE_INVALID_CODE",
                    400,
                    "회차 예외 공통코드를 확인해 주세요."
                );
            }
            const fields = {
                exception_type: SCHEDULE_RECURRENCE_EXCEPTION_TYPES.MODIFIED,
                override_title: input.schedule_title,
                override_start_dt: new Date(input.start_dt),
                override_end_dt: new Date(input.end_dt),
                override_is_all_day: input.is_all_day,
                override_location: input.location,
                override_description: input.description,
                override_color_code: input.color_code,
            };
            await tx.schedule_recurrence_exceptions.upsert({
                where: { schedule_id_original_start_dt: {
                    schedule_id: scheduleId, original_start_dt: originalDate,
                } },
                create: {
                    schedule_id: scheduleId, original_start_dt: originalDate,
                    ...fields, create_user: actor.employeeId,
                },
                update: { ...fields, update_user: actor.employeeId, update_dt: new Date() },
            });
            // 이동된 회차의 예약 시간만 변경하고 다른 회차는 유지합니다.
            if (
                currentReminderMinutes !== null &&
                currentOccurrence.start_dt !== input.start_dt
            ) {
                await replaceScheduleOccurrenceReminderInTransaction(
                    tx,
                    schedule,
                    originalStartDt,
                    input.start_dt,
                    currentReminderMinutes,
                    actor.employeeId
                );
            }

            /**
             * 개별 회차 변경 알림
             *
             * 수정 전 실제 회차 정보와 비교하여 변경된 경우에만
             * 현재 등록된 참석자에게 해당 회차의 변경 알림을 저장합니다.
             */
            const previousOccurrence = {
                ...schedule,
                ...currentOccurrence,
            };

            const nextOccurrence = {
                ...schedule,
                ...input,
            };

            let notification: CreatedNotificationResult | null = null;

            if (
                hasScheduleNotificationChanges(
                    previousOccurrence,
                    nextOccurrence
                )
            ) {
                const employeeIds = await getScheduleNotificationAttendeeIds(
                    tx,
                    scheduleId
                );

                const recipients = await resolveScheduleNotificationRecipients(
                    tx,
                    schedule,
                    employeeIds,
                    actor.employeeId
                );

                notification = await createScheduleNotificationInTransaction(
                    tx,
                    "UPDATED",
                    nextOccurrence,
                    "OCCURRENCE",
                    getScheduleNotificationUserIds(recipients, employeeIds),
                    actor.employeeId
                );
            }

            const detail = await toScheduleDetailItem(tx, current, actor, originalStartDt);
            const target = await getScheduleChangeTarget(tx, authenticatedUser.userId, schedule);

            return {
                schedule: detail,
                target,
                notifications: [notification],
            };
        }

        const nextRecurrence = input.recurrence === undefined
            ? currentRecurrence : input.recurrence;
        const recurrenceValidation = validateScheduleRecurrence(
            nextRecurrence, new Date(input.start_dt),
        );
        if (!recurrenceValidation.success) {
            throw new ScheduleServiceError("SCHEDULE_INVALID_RECURRENCE", 400,
                recurrenceValidation.message);
        }

        // 반복 설정 미전달 시 유지되는 기존 반복 규칙까지 검증
        if (input.recurrence === undefined && nextRecurrence) {
            await validateScheduleCatalog(tx, {
                ...input,
                recurrence: nextRecurrence,
            });
        }
        const ruleChanged = JSON.stringify(currentRecurrence) !== JSON.stringify(nextRecurrence);
        const timeChanged = schedule.start_dt !== input.start_dt ||
            schedule.end_dt !== input.end_dt || schedule.is_all_day !== input.is_all_day;

        const isRecurrenceDisabled =
            currentRecurrence !== null &&
            nextRecurrence === null;

        if (
            !isRecurrenceDisabled &&
            (currentRecurrence || nextRecurrence) &&
            (ruleChanged || timeChanged)
        ) {
            await requireNoOccurrenceHistory(tx, scheduleId);
        }

        if (ruleChanged) {
            if (nextRecurrence) {
                const data = toScheduleRecurrenceData(nextRecurrence, new Date(input.start_dt));
                await tx.schedule_recurrences.upsert({
                    where: { schedule_id: scheduleId },
                    create: { schedule_id: scheduleId, ...data, create_user: actor.employeeId },
                    update: { ...data, update_user: actor.employeeId, update_dt: new Date() },
                });
            } else if (currentRecurrence) {

                /**
                 * 반복 설정 해제
                 *
                 * 원본 일정과 참석자 목록은 유지하고
                 * 반복 회차 관련 데이터만 삭제한다.
                 */
                await tx.schedule_attendee_responses.deleteMany({
                    where: {
                        schedule_id: scheduleId,
                    },
                });

                await tx.schedule_recurrence_exceptions.deleteMany({
                    where: {
                        schedule_id: scheduleId,
                    },
                });

                await tx.schedule_recurrences.delete({
                    where: {
                        schedule_id: scheduleId,
                    },
                });
            }
        }

        const attendeeChanges = input.attendee_ids === undefined
            ? null
            : await replaceScheduleAttendees(
                tx,
                actor,
                schedule,
                input.attendee_ids
            );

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

        /**
         * 일정 전체 알림 설정 및 예약 작업 갱신
         *
         * 미전달은 기존 설정 유지, NULL은 알림 안 함입니다.
         * 시간 또는 반복 설정이 달라진 경우만 예약 작업을 다시 계산하며,
         * 제목이나 참석자 변경만으로 선점 및 기존 실패 횟수를 초기화하지 않습니다.
         */
        const nextReminderMinutes =
            input.reminder_minutes === undefined
                ? currentReminderMinutes
                : input.reminder_minutes;

        const reminderChanged =
            nextReminderMinutes !== currentReminderMinutes;

        if (reminderChanged) {
            await saveScheduleReminderInTransaction(
                tx,
                scheduleId,
                nextReminderMinutes,
                actor.employeeId
            );
        }

        if (
            reminderChanged ||
            (
                nextReminderMinutes !== null &&
                (ruleChanged || timeChanged)
            )
        ) {
            await syncScheduleReminderJobsInTransaction(
                tx,
                toSchedule(updated),
                nextRecurrence,
                nextReminderMinutes,
                actor.employeeId,
                true
            );
        }

        /**
         * 일정 전체 변경 알림
         *
         * 신규 참석자는 참석 요청, 유지된 참석자는 실제 내용 변경 시 변경 알림,
         * 제외된 참석자는 참석 취소 알림을 받습니다.
         * 각 대상은 겹치지 않으며 현재 조회 권한을 재확인합니다.
         */
        const updatedSchedule = toSchedule(updated);

        const contentChanged = hasScheduleNotificationChanges(
            schedule,
            updatedSchedule,
            ruleChanged
        );

        const retainedIds = contentChanged
            ? attendeeChanges?.retained ??
                await getScheduleNotificationAttendeeIds(tx, scheduleId)
            : [];

        const removedIds = attendeeChanges?.removed ?? [];

        const recipients = await resolveScheduleNotificationRecipients(
            tx,
            schedule,
            [...retainedIds, ...removedIds],
            actor.employeeId
        );

        const notifications = [
            await createScheduleNotificationInTransaction(
                tx,
                "INVITATION",
                updatedSchedule,
                nextRecurrence ? "SERIES" : "SINGLE",
                attendeeChanges
                    ? [...attendeeChanges.addedRecipients.values()]
                    : [],
                actor.employeeId
            ),
            await createScheduleNotificationInTransaction(
                tx,
                "UPDATED",
                updatedSchedule,
                currentRecurrence || nextRecurrence ? "SERIES" : "SINGLE",
                getScheduleNotificationUserIds(recipients, retainedIds),
                actor.employeeId
            ),
            await createScheduleNotificationInTransaction(
                tx,
                "REMOVED",
                schedule,
                currentRecurrence ? "SERIES" : "SINGLE",
                getScheduleNotificationUserIds(recipients, removedIds),
                actor.employeeId
            ),
        ];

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
            notifications,
        };
    }, { timeout: 30000 });

    /**
     * DB 트랜잭션 커밋 이후 일정 변경 이벤트 발행
     */
    await Promise.all([
        publishScheduleChangedEvent(result.target),
        publishScheduleNotifications(result.notifications),
    ]);

    return result.schedule;
}

/**
 * 일정 삭제
 *
 * 일정 등록자 본인만 삭제할 수 있다.
 */
async function deleteSchedule(
    authenticatedUser: AuthenticatedUser,
    scheduleId: number,
    originalStartDt?: string,
): Promise<void> {

    const result = await prisma.$transaction(async tx => {

        await lockAdminRole(tx);

        const actor = await getScheduleActor(
            tx,
            authenticatedUser,
        );

        // 예약 작업 실행기와 동일한 순서로 원본 일정 행을 먼저 잠급니다.
        await lockScheduleForReminder(
            tx,
            scheduleId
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

        /**
         * 삭제 전 참석자 및 접근 권한 확인
         *
         * 일정과 참석자 행이 삭제되더라도 알림 원본에는
         * 필요한 최소 정보 및 원본 일정 ID를 보존합니다.
         */
        const employeeIds = await getScheduleNotificationAttendeeIds(
            tx,
            scheduleId
        );

        const recipients = await resolveScheduleNotificationRecipients(
            tx,
            schedule,
            employeeIds,
            actor.employeeId
        );

        const userIds = getScheduleNotificationUserIds(
            recipients,
            employeeIds
        );

        const recurrence = await getScheduleRecurrence(
            tx,
            scheduleId,
            current.start_dt
        );

        let notification: CreatedNotificationResult | null = null;

        if (originalStartDt !== undefined) {
            const occurrence = await getOccurrenceFields(
                tx,
                schedule,
                recurrence,
                originalStartDt
            );

            notification = await createScheduleNotificationInTransaction(
                tx,
                "DELETED",
                {
                    ...schedule,
                    ...occurrence,
                },
                "OCCURRENCE",
                userIds,
                actor.employeeId
            );
            const originalDate = new Date(originalStartDt);
            // 특정 반복 회차 삭제에 사용하는 취소 코드 검증
            if (
                !await areActiveBuiltinCodes(tx, [["SCHEDULE_EXCEPTION_TYPE", "CANCELLED"]])
            ) {
                throw new ScheduleServiceError(
                    "SCHEDULE_INVALID_CODE",
                    400,
                    "회차 예외 공통코드를 확인해 주세요."
                );
            }
            const fields = {
                exception_type: SCHEDULE_RECURRENCE_EXCEPTION_TYPES.CANCELLED,
                override_title: null,
                override_start_dt: null,
                override_end_dt: null,
                override_is_all_day: null,
                override_location: null,
                override_description: null,
                override_color_code: null,
            };
            await tx.schedule_recurrence_exceptions.upsert({
                where: { schedule_id_original_start_dt: {
                    schedule_id: scheduleId, original_start_dt: originalDate,
                } },
                create: { schedule_id: scheduleId, original_start_dt: originalDate,
                    ...fields, create_user: actor.employeeId },
                update: { ...fields, update_user: actor.employeeId, update_dt: new Date() },
            });
            // 삭제된 반복 회차의 미발송 예약 작업만 취소합니다.
            await cancelScheduleReminderJobsInTransaction(
                tx,
                schedule,
                actor.employeeId,
                originalStartDt
            );
        } else {
            notification = await createScheduleNotificationInTransaction(
                tx,
                "DELETED",
                schedule,
                recurrence ? "SERIES" : "SINGLE",
                userIds,
                actor.employeeId
            );

            /**
             * 원본 일정의 미발송 예약 작업을 취소하고 설정 행을 삭제합니다.
             * 예약 작업의 실행 이력과 발송 완료된 공통 알림은 유지합니다.
             */
            await cancelScheduleReminderJobsInTransaction(
                tx,
                schedule,
                actor.employeeId
            );

            await tx.schedule_reminders.deleteMany({
                where: {
                    schedule_id: scheduleId,
                },
            });

            // FK가 RESTRICT이므로 자식 테이블부터 동일 트랜잭션에서 삭제
            await tx.schedule_attendee_responses.deleteMany({ where: { schedule_id: scheduleId } });
            await tx.schedule_recurrence_exceptions.deleteMany({ where: { schedule_id: scheduleId } });
            await tx.schedule_attendees.deleteMany({ where: { schedule_id: scheduleId } });
            await tx.schedule_recurrences.deleteMany({ where: { schedule_id: scheduleId } });
            await tx.schedules.delete({ where: { schedule_id: scheduleId } });
        }

        return {
            target: eventTarget,
            notifications: [notification],
        };
    }, { timeout: 30000 });

    /**
     * DB 트랜잭션 커밋 이후 일정 변경 이벤트 발행
     */
    await Promise.all([
        publishScheduleChangedEvent(result.target),
        publishScheduleNotifications(result.notifications),
    ]);
}

/**
 * DB 예외 정보를 계산 모듈 형식으로 변환
 */
function toScheduleException(row: {
    original_start_dt: Date;
    exception_type: string;
    override_title: string | null;
    override_start_dt: Date | null;
    override_end_dt: Date | null;
    override_is_all_day: boolean | null;
    override_location: string | null;
    override_description: string | null;
    override_color_code: string | null;
}): ScheduleRecurrenceException {
    const original_start_dt = row.original_start_dt.toISOString();
    if (row.exception_type === SCHEDULE_RECURRENCE_EXCEPTION_TYPES.CANCELLED) {
        return { original_start_dt, exception_type: "CANCELLED" };
    }
    if (
        row.exception_type !== SCHEDULE_RECURRENCE_EXCEPTION_TYPES.MODIFIED ||
        row.override_title === null ||
        row.override_start_dt === null ||
        row.override_end_dt === null ||
        row.override_is_all_day === null ||
        !isValidScheduleColor(row.override_color_code) ||
        row.override_end_dt <= row.override_start_dt
    ) {
        throw new Error("올바르지 않은 반복 일정 예외 데이터입니다.");
    }
    return {
        original_start_dt,
        exception_type: "MODIFIED",
        override_title: row.override_title,
        override_start_dt: row.override_start_dt.toISOString(),
        override_end_dt: row.override_end_dt.toISOString(),
        override_is_all_day: row.override_is_all_day,
        override_location: row.override_location,
        override_description: row.override_description,
        override_color_code: row.override_color_code,
    };
}

/**
 * 선택한 회차가 실제로 존재하며 취소되지 않았는지 검증한 후 표시 정보 반환
 */
async function getOccurrenceFields(
    tx: Prisma.TransactionClient,
    schedule: Schedule,
    recurrence: ScheduleRecurrence | null,
    originalStartDt: string,
) {
    if (!recurrence || !isScheduleOccurrenceStart(schedule, recurrence, originalStartDt)) {
        throw new ScheduleServiceError("SCHEDULE_OCCURRENCE_NOT_FOUND", 404,
            "조회할 수 없는 반복 일정 회차입니다.");
    }

    const originalDate = new Date(originalStartDt);
    const row = await tx.schedule_recurrence_exceptions.findUnique({
        where: { schedule_id_original_start_dt: {
            schedule_id: schedule.schedule_id,
            original_start_dt: originalDate,
        } },
    });

    if (row) {
        const exception = toScheduleException(row);
        if (exception.exception_type === "CANCELLED") {
            throw new ScheduleServiceError("SCHEDULE_OCCURRENCE_NOT_FOUND", 404,
                "삭제된 반복 일정 회차입니다.");
        }
        return {
            original_start_dt: originalDate.toISOString(),
            start_dt: exception.override_start_dt,
            end_dt: exception.override_end_dt,
            schedule_title: exception.override_title,
            is_all_day: exception.override_is_all_day,
            location: exception.override_location,
            description: exception.override_description,
            color_code: exception.override_color_code,
            is_exception: true,
        };
    }

    const duration = new Date(schedule.end_dt).getTime() - new Date(schedule.start_dt).getTime();
    return {
        original_start_dt: originalDate.toISOString(),
        start_dt: originalDate.toISOString(),
        end_dt: new Date(originalDate.getTime() + duration).toISOString(),
        is_exception: false,
    };
}

/**
 * 회차 예외 및 참석 응답이 존재하는 시리즈의 규칙/시간 변경 방지
 * 기존 회차 식별자 및 응답 이력을 조용히 삭제하지 않는다.
 */
async function requireNoOccurrenceHistory(
    tx: Prisma.TransactionClient,
    scheduleId: number,
) {
    const exception = await tx.schedule_recurrence_exceptions.findFirst({
        where: { schedule_id: scheduleId },
        select: { exception_id: true },
    });
    const response = await tx.schedule_attendee_responses.findFirst({
        where: { schedule_id: scheduleId },
        select: { employee_id: true },
    });
    const baseResponse = await tx.schedule_attendees.findFirst({
        where: {
            schedule_id: scheduleId,
            response_status: { not: SCHEDULE_ATTENDEE_STATUSES.PENDING },
        },
        select: { employee_id: true },
    });

    if (exception || response || baseResponse) {
        throw new ScheduleServiceError("SCHEDULE_RECURRENCE_HISTORY", 409,
            "개별 회차 변경 또는 참석 응답이 있는 일정은 반복 규칙과 전체 일시를 변경할 수 없습니다. 개별 회차를 수정하거나 새 일정을 등록해 주세요.");
    }
}


/**
 * 참석자 후보 조회 (부서는 본인 소속, 전사는 전체 활성 사용자)
 * 검색 결과를 최대 100명까지 제한한다.
 */
async function getScheduleAttendeeOptions(
    authenticatedUser: AuthenticatedUser,
    scheduleType: ScheduleType,
    departmentId: number | null,
    search: string,
): Promise<ScheduleAttendeeOption[]> {
    return prisma.$transaction(async tx => {
        const actor = await getScheduleActor(tx, authenticatedUser);
        if (
            scheduleType === SCHEDULE_TYPES.PERSONAL ||
            !getCreateScopes(actor).some(scope =>
                scope.schedule_type === scheduleType && scope.department_id === departmentId)
        ) {
            throw new ScheduleServiceError("SCHEDULE_ATTENDEE_SCOPE", 403,
                "해당 범위의 참석자를 선택할 권한이 없습니다.");
        }

        const users = await tx.users.findMany({
            where: {
                is_active: true,
                employees: {
                    ...(scheduleType === SCHEDULE_TYPES.DEPARTMENT
                        ? { department_id: actor.departmentId! }
                        : {}),
                    ...(search ? { OR: [
                        { employee_name: { contains: search } },
                        { employee_number: { contains: search } },
                    ] } : {}),
                },
            },
            orderBy: { user_id: "asc" },
            take: 100,
            select: {
                user_id: true,
                employee_id: true,
                employees: {
                    select: {
                        employee_name: true,
                        departments: { select: { department_name: true } },
                    },
                },
            },
        });

        const options: ScheduleAttendeeOption[] = [];
        for (const user of users) {
            if (await hasScheduleNotificationAccess(tx, user.user_id)) {
                options.push({
                    employee_id: user.employee_id,
                    employee_name: user.employees.employee_name,
                    department_name: user.employees.departments.department_name,
                });
            }
        }
        return options;
    }, { timeout: 30000 });
}

/**
 * 참석자 목록 변경. 유지된 참석자의 기존 응답은 변경하지 않는다.
 */
async function replaceScheduleAttendees(
    tx: Prisma.TransactionClient,
    actor: ScheduleActor,
    schedule: Schedule,
    employeeIds: number[],
) {
    if (employeeIds.length > 100 ||
        new Set(employeeIds).size !== employeeIds.length ||
        employeeIds.some(id => !Number.isSafeInteger(id) || id <= 0) ||
        (schedule.schedule_type === SCHEDULE_TYPES.PERSONAL && employeeIds.length > 0)) {
        throw new ScheduleServiceError("SCHEDULE_INVALID_ATTENDEES", 400, "참석자 설정이 올바르지 않습니다.");
    }

    const existing = await tx.schedule_attendees.findMany({
        where: { schedule_id: schedule.schedule_id },
        select: { employee_id: true },
    });
    const changes = getScheduleAttendeeChanges(
        existing.map((item) => item.employee_id),
        employeeIds
    );
    const { added, removed } = changes;

    // 이미 권한 검증을 마친 신규 참석자의 사용자 ID를 재사용합니다.
    const addedRecipients = new Map<number, number>();

    if (added.length) {
        const users = await tx.users.findMany({
            where: {
                is_active: true,
                employee_id: { in: added },
                ...(schedule.schedule_type === SCHEDULE_TYPES.DEPARTMENT
                    ? { employees: { department_id: schedule.department_id! } }
                    : {}),
            },
            select: { user_id: true, employee_id: true },
        });
        if (users.length !== added.length) {
            throw new ScheduleServiceError("SCHEDULE_INVALID_ATTENDEES", 400,
                "참석자 중 현재 일정에 등록할 수 없는 사용자가 있습니다.");
        }
        for (const user of users) {
            if (!await hasScheduleNotificationAccess(tx, user.user_id)) {
                throw new ScheduleServiceError("SCHEDULE_INVALID_ATTENDEES", 400,
                    "일정 조회 권한이 없는 사용자를 참석자로 등록할 수 없습니다.");
            }
            // 일정 작성자가 본인을 참석자로 추가한 경우 즉시 초대 알림은 생략합니다.
            if (user.employee_id !== actor.employeeId) {
                addedRecipients.set(
                    user.employee_id,
                    user.user_id
                );
            }
        }
    }

    if (removed.length) {
        await tx.schedule_attendee_responses.deleteMany({
            where: { schedule_id: schedule.schedule_id, employee_id: { in: removed } },
        });
        await tx.schedule_attendees.deleteMany({
            where: { schedule_id: schedule.schedule_id, employee_id: { in: removed } },
        });
    }

    if (added.length) {
        // 신규 참석자 등록에 사용하는 미응답 코드 검증
        if (
            !await areActiveBuiltinCodes(tx, [["SCHEDULE_ATTENDEE_STATUS", "PENDING"]])
        ) {
            throw new ScheduleServiceError(
                "SCHEDULE_INVALID_CODE",
                400,
                "참석 상태 공통코드를 확인해 주세요."
            );
        }
        await tx.schedule_attendees.createMany({
            data: added.map(employeeId => ({
                schedule_id: schedule.schedule_id,
                employee_id: employeeId,
                create_user: actor.employeeId,
            })),
        });
    }

    /**
     * 실제 변경된 참석자 목록과 검증된 신규 수신자 반환
     *
     * 호출자는 이 결과로 신규 초대, 변경 및 참석 취소 알림을 분리합니다.
     */
    return {
        ...changes,
        addedRecipients,
    };
}

function toAttendeeStatus(value: string): ScheduleAttendeeStatus {
    const status = Object.values(SCHEDULE_ATTENDEE_STATUSES).find(item => item === value);
    if (!status) throw new Error("올바르지 않은 참석 응답입니다.");
    return status;
}

/**
 * 일정 상세 응답용 참석자 정보.
 * 반복 일정은 선택된 회차의 응답만 사용한다.
 */
async function getScheduleAttendees(
    tx: Prisma.TransactionClient,
    actor: ScheduleActor,
    schedule: Schedule,
    recurrence: ScheduleRecurrence | null,
    originalStartDt?: string,
): Promise<ScheduleAttendee[]> {
    if (schedule.schedule_type === SCHEDULE_TYPES.PERSONAL) return [];

    const rows = await tx.schedule_attendees.findMany({
        where: { schedule_id: schedule.schedule_id },
        orderBy: { employee_id: "asc" },
        include: {
            employees_schedule_attendees_employee_idToemployees: {
                select: {
                    employee_name: true,
                    departments: { select: { department_name: true } },
                },
            },
        },
    });

    const responses = recurrence && originalStartDt
        ? await tx.schedule_attendee_responses.findMany({
            where: {
                schedule_id: schedule.schedule_id,
                original_start_dt: new Date(originalStartDt),
            },
        })
        : [];
    const byEmployee = new Map(responses.map(response => [response.employee_id, response]));

    return rows.map(row => {
        const employee = row.employees_schedule_attendees_employee_idToemployees;
        const selected = recurrence ? byEmployee.get(row.employee_id) : row;
        const isSelf = actor.employeeId === row.employee_id;
        const canReadResponse = isSelf || isScheduleOwner(actor, schedule);
        return {
            employee_id: row.employee_id,
            employee_name: employee.employee_name,
            department_name: employee.departments.department_name,
            response_status: canReadResponse
                ? toAttendeeStatus(selected?.response_status ?? "PENDING")
                : null,
            response_dt: canReadResponse
                ? selected?.response_dt?.toISOString() ?? null
                : null,
            is_self: isSelf,
        };
    });
}

/** 초대된 본인만 참석 여부를 변경할 수 있다. 일정 내용 권한과 별개이다. */
async function respondToSchedule(
    authenticatedUser: AuthenticatedUser,
    scheduleId: number,
    responseStatus: ScheduleAttendeeResponse,
    originalStartDt?: string,
): Promise<void> {
    const target = await prisma.$transaction(async tx => {
        await lockAdminRole(tx);
        const actor = await getScheduleActor(tx, authenticatedUser);
        const row = await findVisibleSchedule(tx, actor, scheduleId);
        const schedule = toSchedule(row);
        if (responseStatus !== "ACCEPTED" && responseStatus !== "DECLINED") {
            throw new ScheduleServiceError("SCHEDULE_INVALID_RESPONSE", 400, "올바르지 않은 응답입니다.");
        }
        const attendee = await tx.schedule_attendees.findUnique({
            where: { schedule_id_employee_id: {
                schedule_id: scheduleId,
                employee_id: actor.employeeId,
            } },
        });
        if (!attendee) {
            throw new ScheduleServiceError("SCHEDULE_ATTENDEE_FORBIDDEN", 403, "참석자로 지정된 사용자만 응답할 수 있습니다.");
        }

        // 사용자가 선택한 참석 응답 코드 검증
        if (
            !await areActiveBuiltinCodes(tx, [["SCHEDULE_ATTENDEE_STATUS", responseStatus]])
        ) {
            throw new ScheduleServiceError(
                "SCHEDULE_INVALID_CODE",
                400,
                "참석 응답 공통코드를 확인해 주세요."
            );
        }
        const recurrence = await getScheduleRecurrence(tx, scheduleId, row.start_dt);
        const now = new Date();
        if (recurrence) {
            if (!originalStartDt) {
                throw new ScheduleServiceError("SCHEDULE_OCCURRENCE_REQUIRED", 400, "응답할 반복 회차를 선택해 주세요.");
            }
            await getOccurrenceFields(tx, schedule, recurrence, originalStartDt);
            const originalDate = new Date(originalStartDt);
            await tx.schedule_attendee_responses.upsert({
                where: { schedule_id_employee_id_original_start_dt: {
                    schedule_id: scheduleId,
                    employee_id: actor.employeeId,
                    original_start_dt: originalDate,
                } },
                create: {
                    schedule_id: scheduleId,
                    employee_id: actor.employeeId,
                    original_start_dt: originalDate,
                    response_status: responseStatus,
                    response_dt: now,
                    create_user: actor.employeeId,
                },
                update: {
                    response_status: responseStatus,
                    response_dt: now,
                    update_user: actor.employeeId,
                    update_dt: now,
                },
            });
        } else {
            if (originalStartDt !== undefined) {
                throw new ScheduleServiceError("SCHEDULE_INVALID_OCCURRENCE", 400, "반복 일정이 아닙니다.");
            }
            await tx.schedule_attendees.update({
                where: { schedule_id_employee_id: {
                    schedule_id: scheduleId,
                    employee_id: actor.employeeId,
                } },
                data: {
                    response_status: responseStatus,
                    response_dt: now,
                    update_user: actor.employeeId,
                    update_dt: now,
                },
            });
        }
        return getScheduleChangeTarget(tx, authenticatedUser.userId, schedule);
    });

    await publishScheduleChangedEvent(target);
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetSchedules = withServiceLogging(
    "SCHEDULES",
    "getSchedules",
    getSchedules
);
export { tracedGetSchedules as getSchedules };

const tracedGetScheduleDetail = withServiceLogging(
    "SCHEDULES",
    "getScheduleDetail",
    getScheduleDetail
);
export { tracedGetScheduleDetail as getScheduleDetail };

const tracedCreateSchedule = withServiceLogging(
    "SCHEDULES",
    "createSchedule",
    createSchedule
);
export { tracedCreateSchedule as createSchedule };

const tracedUpdateSchedule = withServiceLogging(
    "SCHEDULES",
    "updateSchedule",
    updateSchedule
);
export { tracedUpdateSchedule as updateSchedule };

const tracedDeleteSchedule = withServiceLogging(
    "SCHEDULES",
    "deleteSchedule",
    deleteSchedule
);
export { tracedDeleteSchedule as deleteSchedule };

const tracedGetScheduleAttendeeOptions = withServiceLogging(
    "SCHEDULES",
    "getScheduleAttendeeOptions",
    getScheduleAttendeeOptions
);
export { tracedGetScheduleAttendeeOptions as getScheduleAttendeeOptions };

const tracedRespondToSchedule = withServiceLogging(
    "SCHEDULES",
    "respondToSchedule",
    respondToSchedule
);
export { tracedRespondToSchedule as respondToSchedule };
