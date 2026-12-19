import assert from "node:assert/strict";

import { prisma } from "../src/lib/database/prisma";
import {
    getAuthCacheVersion,
    incrementAuthCacheVersion,
} from "../src/lib/redis/cache-version";

/**
 * 실제 DB 공통 캐시 버전 조회 및 트랜잭션 검증
 *
 * 버전 증가를 수행한 후 의도적으로 롤백하여
 * 운영 데이터를 영구적으로 변경하지 않습니다.
 * 다른 권한 변경 작업이 없는 개발 DB에서 실행합니다.
 */
async function main() {

    const before = await getAuthCacheVersion();

    assert.ok(before !== null && before >= BigInt(1));
    console.log("[PASS] DB 공통 캐시 버전 조회:", before.toString());

    const rollback = new Error("테스트 트랜잭션 롤백");

    try {
        await prisma.$transaction(async (tx) => {
            const current = await getAuthCacheVersion(tx);
            assert.equal(current, before);

            const next = await incrementAuthCacheVersion(tx);
            assert.equal(next, before + BigInt(1));

            assert.equal(await getAuthCacheVersion(tx), next);
            console.log("[PASS] 동일 트랜잭션 버전 증가 및 재조회");

            // 테스트용 변경은 영구 저장하지 않습니다.
            throw rollback;
        });
    } catch (error) {
        if (error !== rollback) {
            throw error;
        }
    }

    assert.equal(await getAuthCacheVersion(), before);
    console.log("[PASS] 트랜잭션 롤백 시 기존 버전 유지");
    console.log("\nDB 캐시 버전 검증 완료");
}

main()
    .catch((error: unknown) => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
