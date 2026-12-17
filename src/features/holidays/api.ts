import type { Holiday } from "@/features/holidays/types";

/**
 * 지정된 기간 내 공휴일 조회
 */
export async function getHolidaysApi(
    start: string,
    end: string,
    signal?: AbortSignal
): Promise<Holiday[]> {
    const params = new URLSearchParams({
        start,
        end
    });

    const response = await fetch(
        `/api/holidays?${params.toString()}`,
        {
            cache: "no-store",
            signal
        }
    );

    const result = await response.json();

    if (
        !response.ok ||
        !result.success ||
        !Array.isArray(result.data)
    ) {
        throw new Error("공휴일 조회에 실패했습니다.");
    }

    return result.data;
}