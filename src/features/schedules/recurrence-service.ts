import type { Prisma } from "@/generated/prisma/client";

import type {
    ScheduleRecurrence,
} from "@/features/schedules/types";

import {
    CALENDAR_SETTINGS,
} from "@/features/schedules/schedule-policy";

import {
    validateScheduleRecurrence,
} from "@/features/schedules/validation";

import { withServiceLogging } from "@/lib/logging/service-logger";


/**
 * 반복 일정 DB 조회 데이터
 */
interface ScheduleRecurrenceRow {
    frequency: string;
    repeat_interval: number;
    repeat_weekdays: string | null;
    end_type: string;
    repeat_until: Date | null;
    repeat_count: number | null;
    time_zone: string;
}


/**
 * DB 반복 규칙을 API 응답 형식으로 변환
 */
export function toScheduleRecurrence(
    row: ScheduleRecurrenceRow,
    startDate: Date,
): ScheduleRecurrence {
    if (
        row.time_zone !== CALENDAR_SETTINGS.TIME_ZONE
    ) {
        throw new Error(
            "지원하지 않는 반복 일정 시간대입니다.",
        );
    }

    const result = validateScheduleRecurrence(
        {
            frequency: row.frequency,
            repeat_interval: row.repeat_interval,

            repeat_weekdays:
                row.repeat_weekdays?.split(",") ?? null,

            end_type: row.end_type,

            repeat_until:
                row.repeat_until
                    ?.toISOString()
                    .slice(0, 10) ?? null,

            repeat_count: row.repeat_count,
        },
        startDate,
    );

    if (!result.success || !result.data) {
        throw new Error(
            "올바르지 않은 반복 일정 정보가 저장되어 있습니다.",
        );
    }

    return result.data;
}


/**
 * 반복 규칙을 DB 저장 형식으로 변환
 */
export function toScheduleRecurrenceData(
    recurrence: ScheduleRecurrence,
    startDate: Date,
) {
    const result = validateScheduleRecurrence(
        recurrence,
        startDate,
    );

    if (!result.success || !result.data) {
        throw new Error(
            "올바르지 않은 반복 일정 설정입니다.",
        );
    }

    const rule = result.data;

    return {
        frequency: rule.frequency,
        repeat_interval: rule.repeat_interval,

        repeat_weekdays:
            rule.repeat_weekdays?.join(",") ?? null,

        end_type: rule.end_type,

        repeat_until: rule.repeat_until
            ? new Date(
                `${rule.repeat_until}T00:00:00Z`,
            )
            : null,

        repeat_count: rule.repeat_count,

        time_zone: CALENDAR_SETTINGS.TIME_ZONE,
    };
}


/**
 * 반복 일정 규칙 조회
 */
async function getScheduleRecurrence(
    tx: Prisma.TransactionClient,
    scheduleId: number,
    startDate: Date,
): Promise<ScheduleRecurrence | null> {
    const row = await tx.schedule_recurrences.findUnique({
        where: {
            schedule_id: scheduleId,
        },
    });

    return row
        ? toScheduleRecurrence(row, startDate)
        : null;
}


/**
 * 반복 일정 규칙 등록
 */
async function createScheduleRecurrence(
    tx: Prisma.TransactionClient,
    scheduleId: number,
    recurrence: ScheduleRecurrence,
    startDate: Date,
    employeeId: number,
): Promise<void> {
    await tx.schedule_recurrences.create({
        data: {
            schedule_id: scheduleId,

            ...toScheduleRecurrenceData(
                recurrence,
                startDate,
            ),

            create_user: employeeId,
        },
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetScheduleRecurrence = withServiceLogging(
    "SCHEDULES",
    "getScheduleRecurrence",
    getScheduleRecurrence
);
export { tracedGetScheduleRecurrence as getScheduleRecurrence };

const tracedCreateScheduleRecurrence = withServiceLogging(
    "SCHEDULES",
    "createScheduleRecurrence",
    createScheduleRecurrence
);
export { tracedCreateScheduleRecurrence as createScheduleRecurrence };
