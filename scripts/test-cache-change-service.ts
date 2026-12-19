import assert from "node:assert/strict";

import {
    createCacheChangeService,
} from "../src/features/permissions/cache-change-service";

import type { ErpEventTarget } from "../src/lib/events/types";

/** 공통 데이터 버전과 업무 변경 상태를 검증하는 가상 DB 모델 */
interface TestTransaction {
    version: bigint;
    title: string;
}

/**
 * 실제 DB 없이 트랜잭션 커밋과 롤백,
 * 버전 증가 및 SSE 발행 순서를 검증합니다.
 */
async function main() {

    let db: TestTransaction = {
        version: BigInt(10),
        title: "변경 전",
    };

    let failVersion = false;
    let failCommit = false;
    let failPublish = false;

    const events: ErpEventTarget[] = [];
    const sequence: string[] = [];

    /**
     * 업무 변경과 버전 증가를 임시 객체에 수행하고,
     * 모든 작업이 정상 완료된 경우에만 DB 상태에 반영합니다.
     */
    async function runTransaction<T>(
        work: (tx: TestTransaction) => Promise<T>
    ): Promise<T> {
        const tx = { ...db };
        const result = await work(tx);

        if (failCommit) {
            throw new Error("DB 커밋 실패");
        }

        db = tx;
        sequence.push("COMMIT");
        return result;
    }

    const execute = createCacheChangeService<TestTransaction>({
        async incrementVersion(tx) {
            sequence.push("VERSION");
            if (failVersion) throw new Error("버전 증가 실패");
            tx.version += BigInt(1);
            return tx.version;
        },

        async publishPermissionChanged(target) {
            sequence.push("EVENT");
            if (failPublish) throw new Error("이벤트 발행 실패");
            events.push(target);
        },
    });

    // 데이터 변경과 버전 증가 이후 커밋, 그 다음 이벤트 발행
    const result = await execute(runTransaction, async (tx) => {
        tx.title = "변경 후";
        sequence.push("CHANGE");
        return {
            changed: true,
            value: { success: true },
            target: { scope: "USERS", userIds: [6, 6, 7] },
        };
    });

    assert.deepEqual(result, { success: true });
    assert.equal(db.title, "변경 후");
    assert.equal(db.version, BigInt(11));
    assert.deepEqual(sequence, ["CHANGE", "VERSION", "COMMIT", "EVENT"]);
    assert.deepEqual(events, [{ scope: "USERS", userIds: [6, 7] }]);
    console.log("[PASS] 동일 트랜잭션 버전 증가 및 커밋 후 SSE 발행");

    // 실제 데이터가 변경되지 않은 경우 버전 및 이벤트 유지
    sequence.length = 0;
    await execute(runTransaction, async () => ({
        changed: false,
        value: "변경 없음",
    }));
    assert.equal(db.version, BigInt(11));
    assert.deepEqual(sequence, ["COMMIT"]);
    console.log("[PASS] 변경 없는 요청의 버전 증가 및 이벤트 생략");

    // 영향 사용자가 없어도 전역 버전은 증가합니다.
    await execute(runTransaction, async () => ({
        changed: true,
        value: null,
        target: { scope: "USERS", userIds: [] },
    }));
    assert.equal(db.version, BigInt(12));
    assert.equal(events.length, 1);
    console.log("[PASS] 영향 사용자 없는 변경의 전역 버전 증가");

    // 전역 정책 변경은 전체 사용자에게 재조회 신호를 전달합니다.
    await execute(runTransaction, async () => ({
        changed: true,
        value: null,
        target: { scope: "ALL" },
    }));
    assert.equal(db.version, BigInt(13));
    assert.deepEqual(events[1], { scope: "ALL" });
    console.log("[PASS] 전체 사용자 재조회 이벤트");

    // 업무 처리 실패 시 버전 증가와 이벤트를 실행하지 않습니다.
    sequence.length = 0;
    await assert.rejects(execute(runTransaction, async (tx) => {
        tx.title = "롤백 대상";
        throw new Error("업무 변경 실패");
    }), /업무 변경 실패/);
    assert.equal(db.title, "변경 후");
    assert.equal(db.version, BigInt(13));
    assert.deepEqual(sequence, []);
    console.log("[PASS] 업무 변경 실패 시 후속 처리 미실행");

    // 버전 증가가 실패하면 업무 변경도 롤백되어야 합니다.
    failVersion = true;
    await assert.rejects(execute(runTransaction, async (tx) => {
        tx.title = "롤백 대상";
        return {
            changed: true,
            value: null,
            target: { scope: "ALL" },
        };
    }), /버전 증가 실패/);
    failVersion = false;
    assert.equal(db.title, "변경 후");
    assert.equal(db.version, BigInt(13));
    assert.equal(events.length, 2);
    console.log("[PASS] 버전 증가 실패 시 업무 변경 롤백");

    // 커밋 실패 시 SSE가 선행 발행되지 않습니다.
    failCommit = true;
    await assert.rejects(execute(runTransaction, async (tx) => {
        tx.title = "롤백 대상";
        return {
            changed: true,
            value: null,
            target: { scope: "ALL" },
        };
    }), /DB 커밋 실패/);
    failCommit = false;
    assert.equal(db.title, "변경 후");
    assert.equal(db.version, BigInt(13));
    assert.equal(events.length, 2);
    console.log("[PASS] DB 커밋 실패 시 SSE 발행 차단");

    // 이벤트 발행이 실패하더라도 이미 커밋된 결과는 유지합니다.
    failPublish = true;
    const saved = await execute(runTransaction, async (tx) => {
        tx.title = "Redis 장애 중 변경";
        return {
            changed: true,
            value: "정상 저장",
            target: { scope: "ALL" },
        };
    });
    failPublish = false;
    assert.equal(saved, "정상 저장");
    assert.equal(db.title, "Redis 장애 중 변경");
    assert.equal(db.version, BigInt(14));
    console.log("[PASS] SSE 발행 장애 시 DB 커밋 결과 유지");

    // 잘못된 사용자 대상은 트랜잭션 내부에서 거부합니다.
    await assert.rejects(execute(runTransaction, async () => ({
        changed: true,
        value: null,
        target: { scope: "USERS", userIds: [0] },
    })), /유효하지 않은 캐시 변경 전달 대상/);
    assert.equal(db.version, BigInt(14));
    console.log("[PASS] 잘못된 사용자 전달 대상 거부");

    console.log("\n공통 캐시 변경 서비스 테스트 완료");
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
