import assert from "node:assert/strict";

import {
    bindSqlForDisplay,
} from "../src/lib/logging/sql-parameters";

/**
 * 실제 Prisma 이벤트에서 전달된 문자열 정수 및
 * 업무 코드, 날짜의 허용 정책을 DB 연결 없이 검증합니다.
 */
function main(): void {
    const menuQuery =
        "SELECT `menus`.`menu_id` FROM `menus` " +
        "WHERE (`menus`.`menu_code` = ? AND 1=1) LIMIT ? OFFSET ?";

    const menu = bindSqlForDisplay(
        menuQuery,
        JSON.stringify(["SYS", "1", "0"])
    );

    assert.deepEqual(menu?.parameters, ["SYS", 1, 0]);
    assert.ok(menu?.sql.includes("= 'SYS'"));
    console.log("[PASS] 업무 코드 및 Prisma 문자열 LIMIT/OFFSET");

    const scheduleQuery =
        "SELECT `schedule_id` FROM `schedules` " +
        "WHERE `start_dt` >= ? AND `end_dt` <= ? LIMIT ? OFFSET ?";

    const dates = [
        "2026-12-19T15:00:00.000Z",
        "2026-12-20 15:00:00",
        "10",
        "0",
    ];

    const schedule = bindSqlForDisplay(
        scheduleQuery,
        JSON.stringify(dates)
    );

    assert.deepEqual(
        schedule?.parameters,
        [dates[0], dates[1], 10, 0]
    );

    assert.deepEqual(
        bindSqlForDisplay(
            scheduleQuery,
            JSON.stringify([
                "2026-02-30T00:00:00.000Z",
                "2026-12-20T24:00:00Z",
                "10",
                "9007199254740992",
            ])
        )?.parameters,
        ["[MASKED]", "[MASKED]", 10, "[MASKED]"]
    );

    console.log("[PASS] 업무 처리 일시 및 날짜 유효성 검증");

    const sensitiveQuery =
        "UPDATE `users` SET " +
        "`login_id` = ?, `password_hash` = ?, " +
        "`is_active` = ?, `update_dt` = ? " +
        "WHERE `user_id` = ?";

    const safe = bindSqlForDisplay(
        sensitiveQuery,
        JSON.stringify([
            "USER2",
            "HASH123",
            "1",
            "2026-12-20T12:00:00.000Z",
            "6",
        ])
    );

    assert.deepEqual(
        safe?.parameters,
        ["[MASKED]", "[MASKED]", 1, "2026-12-20T12:00:00.000Z", 6]
    );

    assert.ok(!safe?.sql.includes("USER2"));
    assert.ok(!safe?.sql.includes("HASH123"));

    assert.deepEqual(
        bindSqlForDisplay(
            "SELECT `employee_id` FROM `employees` " +
            "WHERE `birth_date` = ? AND `mobile_phone` = ? " +
            "AND `employee_number` = ?",
            JSON.stringify(["1990-01-01", "01012345678", "EMP001"])
        )?.parameters,
        ["[MASKED]", "[MASKED]", "[MASKED]"]
    );

    console.log("[PASS] 로그인 ID, 비밀번호, 생년월일, 연락처 및 사번 보호");

    assert.deepEqual(
        bindSqlForDisplay(
            menuQuery,
            JSON.stringify(["SYS' OR 1=1", "1e2", "01"])
        )?.parameters,
        ["[MASKED]", "[MASKED]", "[MASKED]"]
    );

    // 기존 로그의 마스킹 결과를 화면 조회 시 다시 해석하더라도
    // 마스킹 이전 원본을 추측하거나 복원하지 않습니다.
    assert.deepEqual(
        bindSqlForDisplay(
            menuQuery,
            JSON.stringify(["[MASKED]", "[MASKED]", "[MASKED]"])
        )?.parameters,
        ["[MASKED]", "[MASKED]", "[MASKED]"]
    );

    assert.deepEqual(
        bindSqlForDisplay(
            menuQuery,
            JSON.stringify(menu?.parameters)
        )?.parameters,
        menu?.parameters
    );

    assert.equal(
        bindSqlForDisplay(menuQuery, "[1]"),
        undefined
    );

    console.log("[PASS] 허용 형식 제한, 기존 마스킹 유지 및 화면 재검증");
    console.log("SQL 파라미터 정책 테스트 완료");
}

main();
