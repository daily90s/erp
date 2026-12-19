import {
    prisma,
} from "../src/lib/database/prisma";

import {
    lockAdminRole,
} from "../src/lib/database/db-lock";

import {
    EMPLOYMENT_STATUS,
    LEGACY_EMPLOYMENT_STATUS,
} from "../src/features/common-codes/constants";

import {
    areActiveBuiltinCodes,
} from "../src/features/common-codes/service";

/**
 * 앱을 중지한 상태에서 실행한다. 알 수 없는 값이 있으면 일괄 롤백한다.
 * 영문 값은 다시 변경하지 않으므로 여러 번 실행해도 안전하다.
 * 재직 상태 외의 계정 활성화/인증 버전/사원 정보는 변경하지 않는다.
 */
async function main() {
    const count = await prisma.$transaction(async tx => {
        // 기존 권한 관리 작업과 재직 상태 전환 작업의 동시 변경 방지
        await lockAdminRole(tx);

        // 1. 전환 대상 영문 코드의 초기화 및 활성 상태 확인
        if (
            !await areActiveBuiltinCodes(
                tx,
                Object.values(EMPLOYMENT_STATUS).map(code => ["EMPLOYMENT_STATUS", code] as const)
            )
        ) {
            throw new Error(
                "공통코드 초기화를 먼저 실행해 주세요."
            );
        }

        // 2. 전환 가능한 기존 한글 코드 및 신규 영문 코드 구성
        const allowed = new Set<string>([
            ...Object.keys(LEGACY_EMPLOYMENT_STATUS),
            ...Object.values(EMPLOYMENT_STATUS),
        ]);
        // DB collation의 대소문자 무시 비교로 다른 코드가 누락되지 않도록 원래 문자열을 검사한다.
        const stored = await tx.employees.findMany({
            select: {
                employment_status: true
            }
        });
        if (stored.some(row => !allowed.has(row.employment_status))) {
            throw new Error(
                "정의되지 않은 재직 상태가 있습니다. 전환을 중단합니다."
            );
        }

        // 3. 기존 한글 재직 상태를 대응하는 영문 코드로 일괄 전환
        let changed = 0;
        for (const [legacy, code] of Object.entries(LEGACY_EMPLOYMENT_STATUS)) {
            changed += (await tx.employees.updateMany({
                where: {
                    employment_status: legacy
                },
                data: {
                    employment_status: code,
                    update_dt: new Date()
                }
            })).count;
        }
        return changed;
    });
    console.log("재직 상태 영문 코드 전환 완료:", count, "건");
}

// 스크립트 실패 시 종료 코드 설정 및 Prisma 연결 해제
void main()
    .catch(error => {
        console.error("재직 상태 전환 실패:", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
