import { prisma } from "@/lib/database/prisma";

import {
    getKasiHolidays,
} from "@/features/holidays/kasi-api";

import type {
    Holiday,
} from "@/features/holidays/types";

import { withServiceLogging } from "@/lib/logging/service-logger";


/**
 * 공휴일 동기화 결과
 */
export interface HolidaySyncResult {
    year: number;
    month: number;
    created: number;
    updated: number;
    deleted: number;
    unchanged: number;
}


/**
 * 월별 공휴일 데이터 동기화
 */
async function syncHolidays(
    year: number,
    month: number,
): Promise<HolidaySyncResult> {

    /**
     * 외부 API 조회는 트랜잭션 진입 전에 수행한다.
     */
    const sourceHolidays = await getKasiHolidays(
        year,
        month,
    );

    const monthStart = new Date(
        Date.UTC(year, month - 1, 1),
    );

    const monthEnd = new Date(
        Date.UTC(year, month, 0),
    );

    return prisma.$transaction(async tx => {

        const existingHolidays =
            await tx.holidays.findMany({
                where: {
                    holiday_date: {
                        gte: monthStart,
                        lte: monthEnd,
                    },
                },
            });

        /**
         * 외부 API의 비정상적인 빈 응답으로
         * 기존 데이터가 삭제되는 것을 방지한다.
         */
        if (
            sourceHolidays.length === 0 &&
            existingHolidays.length > 0
        ) {
            throw new Error(
                "기존 공휴일이 존재하지만 API 조회 결과가 비어 있습니다.",
            );
        }

        const existingMap = new Map(
            existingHolidays.map(holiday => [
                `${holiday.holiday_date.toISOString().substring(0, 10)}:${holiday.holiday_seq}`,
                holiday,
            ]),
        );

        const sourceKeys = new Set<string>();

        const result: HolidaySyncResult = {
            year,
            month,
            created: 0,
            updated: 0,
            deleted: 0,
            unchanged: 0,
        };

        for (const source of sourceHolidays) {

            const key =
                `${source.holiday_date}:${source.holiday_seq}`;

            sourceKeys.add(key);

            const existing = existingMap.get(key);

            if (!existing) {

                await tx.holidays.create({
                    data: {
                        holiday_date: new Date(
                            `${source.holiday_date}T00:00:00.000Z`,
                        ),
                        holiday_name: source.holiday_name,
                        holiday_seq: source.holiday_seq,
                        date_kind: source.date_kind,
                        is_holiday: source.is_holiday,
                    },
                });

                result.created++;
                continue;
            }

            const isChanged =
                existing.holiday_name !==
                source.holiday_name ||
                existing.date_kind !==
                source.date_kind ||
                existing.is_holiday !==
                source.is_holiday;

            if (!isChanged) {
                result.unchanged++;
                continue;
            }

            await tx.holidays.update({
                where: {
                    holiday_id: existing.holiday_id,
                },
                data: {
                    holiday_name: source.holiday_name,
                    date_kind: source.date_kind,
                    is_holiday: source.is_holiday,
                    update_dt: new Date(),
                },
            });

            result.updated++;
        }

        /**
         * 공식 데이터에서 제거된 공휴일 정리
         */
        const deletedIds = existingHolidays
            .filter(holiday => {

                const key =
                    `${holiday.holiday_date.toISOString().substring(0, 10)}:${holiday.holiday_seq}`;

                return !sourceKeys.has(key);
            })
            .map(holiday => holiday.holiday_id);

        if (deletedIds.length > 0) {

            const deleted = await tx.holidays.deleteMany({
                where: {
                    holiday_id: {
                        in: deletedIds,
                    },
                },
            });

            result.deleted = deleted.count;
        }

        return result;
    });
}

/**
 * 공휴일 조회 최대 기간
 */
const MAX_HOLIDAY_QUERY_DAYS = 366;


/**
 * 공휴일 조회 조건 오류
 */
export class HolidayQueryError extends Error {

    constructor(message: string) {
        super(message);
        this.name = "HolidayQueryError";
    }
}


/**
 * 날짜 형식 및 유효성 검증
 */
function parseHolidayQueryDate(
    value: string,
): Date {

    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new HolidayQueryError(
            "날짜 형식은 YYYY-MM-DD이어야 합니다.",
        );
    }

    const year = Number(value.substring(0, 4));

    const date = new Date(
        `${value}T00:00:00.000Z`,
    );

    if (
        year < 1900 ||
        year > 9999 ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().substring(0, 10) !== value
    ) {
        throw new HolidayQueryError(
            "유효하지 않은 날짜입니다.",
        );
    }

    return date;
}


/**
 * 기간별 공휴일 조회
 *
 * 시작일 포함, 종료일 미포함
 */
async function getHolidays(
    startDate: string,
    endDate: string,
): Promise<Holiday[]> {

    const start = parseHolidayQueryDate(startDate);
    const end = parseHolidayQueryDate(endDate);

    if (start.getTime() >= end.getTime()) {
        throw new HolidayQueryError(
            "종료일은 시작일보다 이후여야 합니다.",
        );
    }

    const rangeDays =
        (end.getTime() - start.getTime()) /
        (24 * 60 * 60 * 1000);

    if (rangeDays > MAX_HOLIDAY_QUERY_DAYS) {
        throw new HolidayQueryError(
            "공휴일 조회는 최대 366일까지 가능합니다.",
        );
    }

    const holidays = await prisma.holidays.findMany({
        where: {
            holiday_date: {
                gte: start,
                lt: end,
            },
            is_holiday: "Y",
        },

        select: {
            holiday_id: true,
            holiday_date: true,
            holiday_name: true,
            holiday_seq: true,
            date_kind: true,
        },

        orderBy: [
            {
                holiday_date: "asc",
            },
            {
                holiday_seq: "asc",
            },
        ],
    });

    return holidays.map(
        holiday => ({
            holiday_id: holiday.holiday_id,
            holiday_date:
                holiday.holiday_date
                    .toISOString()
                    .substring(0, 10),
            holiday_name: holiday.holiday_name,
            holiday_seq: holiday.holiday_seq,
            date_kind: holiday.date_kind,
            is_holiday: "Y",
        }),
    );
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedSyncHolidays = withServiceLogging(
    "HOLIDAYS",
    "syncHolidays",
    syncHolidays
);
export { tracedSyncHolidays as syncHolidays };

const tracedGetHolidays = withServiceLogging(
    "HOLIDAYS",
    "getHolidays",
    getHolidays
);
export { tracedGetHolidays as getHolidays };
