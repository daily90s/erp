import type {
    HolidaySourceItem,
} from "@/features/holidays/types";


const KASI_HOLIDAY_API_URL =
    "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo";

const PAGE_SIZE = 100;
const TIMEOUT_MS = 10000;


interface KasiHolidayItem {
    locdate: number | string;
    dateName: string;
    dateKind: string;
    isHoliday: string;
    seq: number | string;
}


interface KasiHolidayResponse {
    response?: {
        header?: {
            resultCode: string;
            resultMsg: string;
        };
        body?: {
            items?: {
                item?: KasiHolidayItem | KasiHolidayItem[];
            } | "";
            totalCount: number | string;
        };
    };
}


/**
 * 공공데이터 인증키 조회
 */
function getServiceKey(): string {

    const key = process.env.KASI_HOLIDAY_API_KEY?.trim();

    if (!key) {
        throw new Error(
            "공휴일 API 인증키가 설정되지 않았습니다.",
        );
    }

    try {
        return decodeURIComponent(key);
    } catch {
        throw new Error(
            "공휴일 API 인증키 형식이 올바르지 않습니다.",
        );
    }
}


/**
 * 공공데이터 날짜를 YYYY-MM-DD 형식으로 변환
 */
function formatHolidayDate(
    value: number | string,
): string {

    const raw = String(value);

    if (!/^\d{8}$/.test(raw)) {
        throw new Error(
            "공휴일 날짜 형식이 올바르지 않습니다.",
        );
    }

    const date =
        `${raw.substring(0, 4)}-${raw.substring(4, 6)}-${raw.substring(6, 8)}`;

    const parsed = new Date(
        `${date}T00:00:00.000Z`,
    );

    if (
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().substring(0, 10) !== date
    ) {
        throw new Error(
            "유효하지 않은 공휴일 날짜입니다.",
        );
    }

    return date;
}


/**
 * 공공데이터 응답을 ERP 공휴일 데이터로 변환
 */
function toHolidaySourceItem(
    item: KasiHolidayItem,
): HolidaySourceItem {

    const holidayDate = formatHolidayDate(
        item.locdate,
    );

    const holidayName = item.dateName?.trim();
    const holidaySeq = Number(item.seq);

    if (
        !holidayName ||
        holidayName.length > 100 ||
        !Number.isSafeInteger(holidaySeq) ||
        holidaySeq < 1 ||
        holidaySeq > 2147483647 ||
        !/^\d{2}$/.test(item.dateKind) ||
        (item.isHoliday !== "Y" &&
            item.isHoliday !== "N")
    ) {
        throw new Error(
            "공휴일 응답 데이터가 올바르지 않습니다.",
        );
    }

    return {
        holiday_date: holidayDate,
        holiday_name: holidayName,
        holiday_seq: holidaySeq,
        date_kind: item.dateKind,
        is_holiday: item.isHoliday,
    };
}


/**
 * 한국천문연구원 월별 공휴일 조회
 */
export async function getKasiHolidays(
    year: number,
    month: number,
): Promise<HolidaySourceItem[]> {

    if (
        !Number.isInteger(year) ||
        year < 1900 ||
        year > 9999 ||
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12
    ) {
        throw new Error(
            "공휴일 조회 연월이 올바르지 않습니다.",
        );
    }

    const holidays: HolidaySourceItem[] = [];

    const monthValue = String(month).padStart(2, "0");

    const expectedMonth = `${year}-${monthValue}-`;

    const serviceKey = getServiceKey();

    let pageNo = 1;
    let expectedTotal: number | undefined;

    while (true) {

        const url = new URL(KASI_HOLIDAY_API_URL);

        url.searchParams.set("ServiceKey", serviceKey);
        url.searchParams.set("solYear", String(year));
        url.searchParams.set("solMonth", monthValue);
        url.searchParams.set("pageNo", String(pageNo));
        url.searchParams.set("numOfRows", String(PAGE_SIZE));
        url.searchParams.set("_type", "json");

        let data: KasiHolidayResponse;

        try {
            const response = await fetch(url, {
                cache: "no-store",
                signal: AbortSignal.timeout(TIMEOUT_MS),
            });

            if (!response.ok) {
                throw new Error("HTTP_ERROR");
            }

            data = await response.json();

        } catch {
            throw new Error(
                "공휴일 API 호출에 실패했습니다.",
            );
        }

        if (
            data?.response?.header?.resultCode !== "00"
        ) {
            throw new Error(
                "공휴일 API가 오류를 반환했습니다.",
            );
        }

        const body = data.response.body;

        if (!body) {
            throw new Error(
                "공휴일 API 응답 본문이 없습니다.",
            );
        }

        const totalCount = Number(body.totalCount);

        if (
            !Number.isSafeInteger(totalCount) ||
            totalCount < 0 ||
            totalCount > 1000 ||
            (
                expectedTotal !== undefined &&
                expectedTotal !== totalCount
            )
        ) {
            throw new Error(
                "공휴일 조회 건수가 올바르지 않습니다.",
            );
        }

        expectedTotal = totalCount;

        const items = body.items;

        const item = items && items.item;

        const pageItems = item
            ? Array.isArray(item)
                ? item
                : [item]
            : [];

        for (const pageItem of pageItems) {

            const holiday = toHolidaySourceItem(
                pageItem,
            );

            if (
                !holiday.holiday_date.startsWith(
                    expectedMonth,
                )
            ) {
                throw new Error(
                    "조회 범위를 벗어난 공휴일 데이터입니다.",
                );
            }

            holidays.push(holiday);
        }

        if (holidays.length === totalCount) {
            break;
        }

        if (
            holidays.length > totalCount ||
            pageItems.length === 0 ||
            pageNo >= Math.ceil(totalCount / PAGE_SIZE)
        ) {
            throw new Error(
                "공휴일 API 데이터가 누락되었습니다.",
            );
        }

        pageNo++;
    }

    const uniqueKeys = new Set(
        holidays.map(
            holiday =>
                `${holiday.holiday_date}:${holiday.holiday_seq}`,
        ),
    );

    if (uniqueKeys.size !== holidays.length) {
        throw new Error(
            "중복된 공휴일 데이터가 반환되었습니다.",
        );
    }

    return holidays;
}