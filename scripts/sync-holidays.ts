import { prisma } from "../src/lib/database/prisma";

import {
    syncHolidays,
} from "../src/features/holidays/service";


/**
 * 공휴일 동기화 실행
 */
async function main(): Promise<void> {

    const year = Number(process.argv[2]);

    const month = process.argv[3] !== undefined
        ? Number(process.argv[3])
        : undefined;

    if (
        !Number.isInteger(year) ||
        year < 1900 ||
        year > 9999
    ) {
        throw new Error(
            "조회 연도를 올바르게 입력해 주세요.",
        );
    }

    if (
        month !== undefined &&
        (
            !Number.isInteger(month) ||
            month < 1 ||
            month > 12
        )
    ) {
        throw new Error(
            "조회 월은 1부터 12까지 입력해 주세요.",
        );
    }

    const months = month !== undefined
        ? [month]
        : Array.from(
            { length: 12 },
            (_, index) => index + 1,
        );

    console.log(
        `${year}년 공휴일 동기화를 시작합니다.`,
    );

    for (const targetMonth of months) {

        const result = await syncHolidays(
            year,
            targetMonth,
        );

        console.log(
            `[${year}-${String(targetMonth).padStart(2, "0")}] ` +
            `등록: ${result.created}, ` +
            `수정: ${result.updated}, ` +
            `삭제: ${result.deleted}, ` +
            `유지: ${result.unchanged}`,
        );
    }

    console.log(
        "공휴일 동기화가 완료되었습니다.",
    );
}


main()
    .catch(error => {
        console.error(
            "공휴일 동기화 실패:",
            error instanceof Error
                ? error.message
                : "알 수 없는 오류",
        );

        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });