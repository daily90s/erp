import { incrementAuthCacheVersion } from "../src/lib/redis/cache-version";
import {
    prisma,
} from "../src/lib/database/prisma";

import {
    lockAdminRole,
} from "../src/lib/database/db-lock";

import {
    COMMON_CODE_SEEDS,
} from "../src/features/common-codes/constants";

import {
    COMMON_CODE_MENU,
    COMMON_CODE_PERMISSIONS,
} from "../src/features/common-codes/policy";

/**
 * 기존 SYS 메뉴 구조를 기준으로 공통코드 메뉴를 추가한다.
 * 과거 초기화 스크립트의 SYSTEM/USER 등 구 코드와 섞어 실행하지 않는다.
 * 같은 코드 또는 경로가 다른 메뉴에 연결된 경우 작업을 롤백한다.
 */
async function main() {
    await prisma.$transaction(async tx => {
        // 권한 관리 작업과 메뉴 및 코드 초기화 작업의 동시 변경 방지
        await lockAdminRole(tx);

        // 1. 활성 시스템 관리 상위 메뉴 확인
        const parent = await tx.menus.findUnique({
            where: {
                menu_code: "SYS"
            }
        });
        if (!parent || parent.use_yn !== "Y") {
            throw new Error(
                "활성 시스템 관리(SYS) 메뉴를 찾을 수 없습니다."
            );
        }

        // 2. 기존 메뉴 코드 및 경로 충돌 확인
        const existing = await tx.menus.findUnique({
            where: {
                menu_code: COMMON_CODE_MENU
            }
        });
        const path = await tx.menus.findUnique({
            where: {
                menu_path: "/common-codes"
            }
        });
        if (
            (
                existing &&
                (
                    existing.menu_path !== "/common-codes" ||
                    existing.parent_menu_id !== parent.menu_id
                )
            ) ||
            (path && path.menu_code !== COMMON_CODE_MENU)
        ) {
            throw new Error(
                "공통코드 메뉴 연결이 기존 설정과 충돌합니다."
            );
        }

        // 3. 공통코드 메뉴 미등록 시 신규 등록
        let permissionDataChanged = existing === null;
        const menu = existing ?? await tx.menus.create({
            data: {
                menu_code: COMMON_CODE_MENU,
                menu_name: "공통코드 관리",
                menu_path: "/common-codes",
                parent_menu_id: parent.menu_id,
                menu_icon: "Settings",
                sort_order: 50,
                use_yn: "Y",
            },
        });

        // 4. 공통코드 상세 기능 권한 등록
        for (const [index, entry] of Object.entries(COMMON_CODE_PERMISSIONS).entries()) {
            const [key, permission] = entry;
            const name = ({
                READ: "조회",
                CREATE: "등록",
                UPDATE: "수정",
                DELETE: "삭제"
            } as Record<string, string>)[key];
            const row = await tx.permissions.findUnique({
                where: {
                    permission_code: permission
                }
            });
            if (row && row.menu_id !== menu.menu_id) {
                throw new Error(
                    "상세 권한 연결 충돌: " + permission
                );
            }

            // 기존 권한 설정은 보존하고 미등록 권한만 생성
            if (!row) {
                await tx.permissions.create({
                    data: {
                        menu_id: menu.menu_id,
                        permission_code: permission,
                        permission_name: name,
                        permission_description: "공통코드 " + name,
                        security_level: "RESTRICTED",
                        sort_order: (index + 1) * 10,
                        use_yn: "Y",
                    },
                });

                permissionDataChanged = true;
            }
        }

        /**
         * 5. 내장 공통코드 그룹 및 상세코드 등록
         *
         * 기존 관리자의 명칭, 비고, 정렬 변경은 유지하며
         * 내장 그룹 또는 코드가 비활성 상태이면 초기화 작업을 중단합니다.
         */
        for (const definition of COMMON_CODE_SEEDS) {
            const group = await tx.code_groups.upsert({
                where: { group_code: definition.code },
                create: {
                    group_code: definition.code,
                    group_name: definition.name
                },
                update: {},
            });
            if (group.use_yn !== "Y") {
                throw new Error(
                    "내장 코드 그룹이 비활성 상태입니다: " + definition.code
                );
            }
            for (const [index, [code, label]] of definition.items.entries()) {
                const item = await tx.codes.upsert({
                    where: {
                        code_group_id_code: {
                            code_group_id: group.code_group_id,
                            code
                        }
                    },
                    create: {
                        code_group_id: group.code_group_id,
                        code,
                        code_name: label,
                        sort_order: (index + 1) * 10
                    },
                    update: {},
                });
                if (item.use_yn !== "Y") {
                    throw new Error(
                        "내장 코드가 비활성 상태입니다: " + definition.code + "/" + code
                    );
                }
            }
        }

        // 메뉴 또는 상세 권한이 실제 추가된 경우에만 동일 트랜잭션에서 버전을 증가시킵니다.
        // 일반 공통코드 명칭 및 데이터는 유효 권한 캐시의 구성 요소가 아닙니다.
        if (permissionDataChanged) {
            await incrementAuthCacheVersion(tx);
        }
    }, {
        timeout: 30000,
    });
    // 카탈로그 확장 시 완료 메시지에도 실제 등록 대상 개수를 반영합니다.
    const codeCount = COMMON_CODE_SEEDS.reduce(
        (sum, group) => sum + group.items.length,
        0
    );

    console.log(
        `공통코드 초기화 완료: ${COMMON_CODE_SEEDS.length}개 그룹, ${codeCount}개 내장 코드 및 메뉴/상세 권한 확인`
    );
}

// 스크립트 실패 시 종료 코드 설정 및 Prisma 연결 해제
void main()
    .catch(error => {
        console.error("공통코드 초기화 실패:", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
