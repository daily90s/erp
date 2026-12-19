import assert from "node:assert/strict";
import {
    prisma,
} from "../src/lib/database/prisma";

import {
    COMMON_CODE_SEEDS,
    EMPLOYMENT_STATUS,
} from "../src/features/common-codes/constants";

import {
    areActiveBuiltinCodes,
} from "../src/features/common-codes/service";

import {
    COMMON_CODE_MENU,
    COMMON_CODE_PERMISSIONS,
} from "../src/features/common-codes/policy";

/**
 * 초기화 및 데이터 전환 후 실제 DB를 읽기 전용으로 점검한다.
 * 운영 데이터를 변경하거나 새로운 알림을 발송하지 않는다.
 */
async function main() {
    await prisma.$transaction(async tx => {
        // 1. 내장 그룹과 상세코드가 모두 등록 및 활성화되었는지 검사
        const pairs = COMMON_CODE_SEEDS.flatMap(group =>
            group.items.map(([code]) => [group.code, code] as const)
        );
        assert.equal(await areActiveBuiltinCodes(tx, pairs), true);
        assert.equal(await areActiveBuiltinCodes(tx, [["NOTIFICATION_TYPE", "UNKNOWN"]]), false);
        // 2. 기존 사원의 재직 상태가 영문 코드로 전환되었는지 검사
        const statuses = await tx.employees.findMany({
            select: {
                employment_status: true
            }
        });
        for (const row of statuses) {
            assert.ok(
                Object.values(EMPLOYMENT_STATUS).some(code => code === row.employment_status),
                "미전환 재직 상태"
            );
        }

        // 3. 공통코드 관리 메뉴 및 상세 권한 등록 확인
        const menu = await tx.menus.findUnique({
            where: {
                menu_code: COMMON_CODE_MENU
            },
            select: {
                menu_id: true,
                menu_path: true
            }
        });
        assert.equal(menu?.menu_path, "/common-codes");
        const permissions = await tx.permissions.count({
            where: {
                menu_id: menu!.menu_id,
                permission_code: {
                    in: Object.values(COMMON_CODE_PERMISSIONS)
                }
            }
        });
        assert.equal(permissions, 4);
    });
    const codeCount = COMMON_CODE_SEEDS.reduce(
        (sum, group) => sum + group.items.length,
        0
    );

    console.log(
        `[PASS] DB 공통코드 ${codeCount}개, 재직 상태 및 메뉴/권한 검증`
    );
}

// 스크립트 실패 시 종료 코드 설정 및 Prisma 연결 해제
void main()
    .catch(error => {
        console.error(error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
