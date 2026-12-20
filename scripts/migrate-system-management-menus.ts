import {
    prisma,
} from "../src/lib/database/prisma";

import {
    lockAdminRole,
} from "../src/lib/database/db-lock";

import {
    incrementAuthCacheVersion,
} from "../src/lib/redis/cache-version";

import {
    LOG_MENU_CODE,
    LOG_PERMISSION_CODES,
} from "../src/features/logging/policy";

const ACCOUNT_MENU_PATH = "/account-management";
const LOG_MENU_PATH = "/logs";

/**
 * 시스템 관리 메뉴 계층 이전 및 로그 관리 등록
 *
 * - 계정 관리의 기존 menu_id 및 상세 권한, 역할 연결 유지
 * - ADMIN_ACCOUNT 메뉴를 SYS_ACCOUNT로 변경
 * - 계정 관리 이전 후 사용하지 않는 ADMIN 그룹 메뉴 제거
 * - SYS_LOG 메뉴와 조회 상세 권한 미등록 시 등록
 * - 예상하지 못한 기존 데이터가 있으면 모든 변경 롤백
 * - 실제 변경 시 같은 트랜잭션에서 권한 캐시 버전 증가
 *
 * ADMIN 시스템 역할 및 관리자 계정 보호 정책은 변경하지 않습니다.
 * 개발 서버 및 알림 워커를 중지한 상태에서 실행합니다.
 */
async function main() {

    const result = await prisma.$transaction(
        async (tx) => {

            // 기존 메뉴 및 권한 변경 작업과 직렬화합니다.
            await lockAdminRole(tx);

            /**
             * 1. 현재 시스템 관리 메뉴 체계 확인
             */
            const system = await tx.menus.findUnique({
                where: {
                    menu_code: "SYS",
                },
            });

            if (
                !system ||
                system.use_yn !== "Y" ||
                system.parent_menu_id !== null ||
                system.menu_path !== null
            ) {
                throw new Error(
                    "활성 SYS 최상위 그룹 메뉴를 찾을 수 없습니다."
                );
            }

            const legacyRoot = await tx.menus.findUnique({
                where: {
                    menu_code: "ADMIN",
                },
            });

            const legacyAccount = await tx.menus.findUnique({
                where: {
                    menu_code: "ADMIN_ACCOUNT",
                },
            });

            const currentAccount = await tx.menus.findUnique({
                where: {
                    menu_code: "SYS_ACCOUNT",
                },
            });

            if (
                (legacyAccount && currentAccount) ||
                (!legacyAccount && !currentAccount)
            ) {
                throw new Error(
                    "계정 관리 메뉴가 중복되었거나 존재하지 않습니다."
                );
            }

            const account =
                legacyAccount ?? currentAccount;

            // TypeScript에서 메뉴 존재 여부를 확정합니다.
            if (!account) {
                throw new Error(
                    "계정 관리 메뉴를 찾을 수 없습니다."
                );
            }

            if (
                account.menu_path !== ACCOUNT_MENU_PATH
            ) {
                throw new Error(
                    "계정 관리 메뉴 경로가 예상과 다릅니다."
                );
            }

            if (
                legacyAccount &&
                (
                    !legacyRoot ||
                    account.parent_menu_id !== legacyRoot.menu_id
                )
            ) {
                throw new Error(
                    "기존 ADMIN_ACCOUNT 메뉴의 상위 메뉴가 일치하지 않습니다."
                );
            }

            if (
                currentAccount &&
                account.parent_menu_id !== system.menu_id
            ) {
                throw new Error(
                    "SYS_ACCOUNT 메뉴의 상위 메뉴가 일치하지 않습니다."
                );
            }

            /**
             * 2. 삭제 대상 ADMIN 그룹의 참조 확인
             *
             * 기존 관리자 도구는 시스템 관리(SYS)의
             * 하위 그룹 메뉴로 등록되어 있습니다.
             *
             * 계정 관리 외의 하위 메뉴 및 역할, 상세 권한,
             * 즐겨찾기 연결은 임의 삭제하지 않습니다.
             */
            if (legacyRoot) {

                /**
                 * 기존 관리자 도구의 메뉴 계층 확인
                 *
                 * SYS 하위에 등록된 경로 없는 그룹 메뉴인
                 * 경우에만 제거를 허용합니다.
                 */
                if (
                    legacyRoot.parent_menu_id !== system.menu_id ||
                    legacyRoot.menu_path !== null
                ) {
                    throw new Error(
                        "기존 ADMIN 메뉴가 시스템 관리 하위 그룹 메뉴가 아닙니다."
                    );
                }

                /**
                 * 계정 관리 외의 하위 메뉴 존재 여부 확인
                 */
                const children = await tx.menus.findMany({
                    where: {
                        parent_menu_id: legacyRoot.menu_id,
                        menu_id: {
                            not: account.menu_id,
                        },
                    },
                    select: {
                        menu_code: true,
                    },
                });

                if (children.length > 0) {
                    throw new Error(
                        "ADMIN 아래에 다른 메뉴가 존재합니다: " +
                        children
                            .map((menu) => menu.menu_code)
                            .join(", ")
                    );
                }

                /**
                 * 기존 관리자 도구의 역할 연결 확인
                 */
                const roleMappings = await tx.role_menus.count({
                    where: {
                        menu_id: legacyRoot.menu_id,
                    },
                });

                /**
                 * 기존 관리자 도구의 상세 권한 확인
                 */
                const permissions = await tx.permissions.count({
                    where: {
                        menu_id: legacyRoot.menu_id,
                    },
                });

                /**
                 * 기존 관리자 도구의 즐겨찾기 연결 확인
                 */
                const favorites = await tx.user_favorite_menus.count({
                    where: {
                        menu_id: legacyRoot.menu_id,
                    },
                });

                if (
                    roleMappings > 0 ||
                    permissions > 0 ||
                    favorites > 0
                ) {
                    throw new Error(
                        "ADMIN 그룹에 삭제 전 확인할 참조가 있습니다. " +
                        "역할 연결: " + roleMappings +
                        ", 상세 권한: " + permissions +
                        ", 즐겨찾기: " + favorites
                    );
                }
            }

            /**
             * 3. 계정 관리 메뉴 이전
             *
             * ADMIN_ACCOUNT 메뉴를 SYS_ACCOUNT로 변경하고
             * 시스템 관리(SYS) 직속 메뉴로 이동합니다.
             *
             * menu_id를 그대로 유지하여 하위 데이터의 FK 및
             * 기존 역할 매핑을 변경하지 않습니다.
             */
            if (legacyAccount) {

                /**
                 * 시스템 관리 하위 메뉴명 중복 확인
                 */
                const duplicateName = await tx.menus.findFirst({
                    where: {
                        parent_menu_id: system.menu_id,
                        menu_name: account.menu_name,
                        menu_id: {
                            not: account.menu_id,
                        },
                    },
                });

                if (duplicateName) {
                    throw new Error(
                        "시스템 관리 하위에 동일한 계정 관리 메뉴명이 있습니다."
                    );
                }

                /**
                 * 기존 계정 관리 메뉴 정보 변경
                 *
                 * 메뉴 식별값, 경로 및 기존 설정은 유지하고
                 * 메뉴 코드, 상위 메뉴 및 정렬 순서만 변경합니다.
                 */
                await tx.menus.update({
                    where: {
                        menu_id: account.menu_id,
                    },
                    data: {
                        menu_code: "SYS_ACCOUNT",
                        parent_menu_id: system.menu_id,
                        sort_order: 60,
                        update_user: null,
                        update_dt: new Date(),
                    },
                });
            }

            /**
             * 4. 기존 ADMIN 그룹 제거
             *
             * 계정 관리 메뉴 이전이 완료된 후
             * 사용하지 않는 관리자 도구 그룹을 제거합니다.
             *
             * 메뉴 테이블의 그룹 행만 제거하며
             * roles 테이블의 ADMIN 역할에는 접근하지 않습니다.
             */
            if (legacyRoot) {

                await tx.menus.delete({
                    where: {
                        menu_id: legacyRoot.menu_id,
                    },
                });
            }

            /**
             * 5. 로그 관리 메뉴 확인 및 등록
             *
             * 이미 등록한 로그 메뉴가 정상적으로 연결되어 있다면
             * 기존 설정을 유지합니다.
             */
            const existingLog = await tx.menus.findUnique({
                where: {
                    menu_code: LOG_MENU_CODE,
                },
            });

            const logPath = await tx.menus.findUnique({
                where: {
                    menu_path: LOG_MENU_PATH,
                },
            });

            /**
             * 기존 로그 관리 메뉴의 코드, 경로 및
             * 상위 메뉴 연결 정보 확인
             */
            if (
                (
                    existingLog &&
                    (
                        existingLog.parent_menu_id !== system.menu_id ||
                        existingLog.menu_path !== LOG_MENU_PATH
                    )
                ) ||
                (
                    logPath &&
                    logPath.menu_code !== LOG_MENU_CODE
                )
            ) {
                throw new Error(
                    "로그 관리 메뉴 코드 또는 경로가 기존 설정과 충돌합니다."
                );
            }

            /**
             * 신규 로그 관리 메뉴명 중복 확인
             */
            if (!existingLog) {

                const duplicateName = await tx.menus.findFirst({
                    where: {
                        parent_menu_id: system.menu_id,
                        menu_name: "로그 관리",
                    },
                });

                if (duplicateName) {
                    throw new Error(
                        "로그 관리 메뉴명이 중복됩니다."
                    );
                }
            }

            /**
             * 로그 관리 메뉴 미등록 시 신규 등록
             */
            const log =
                existingLog ??
                await tx.menus.create({
                    data: {
                        parent_menu_id: system.menu_id,
                        menu_code: LOG_MENU_CODE,
                        menu_name: "로그 관리",
                        menu_path: LOG_MENU_PATH,
                        menu_icon: "FileText",
                        sort_order: 90,
                        use_yn: "Y",
                    },
                });

            /**
             * 6. 로그 조회 상세 권한 등록
             *
             * 기존 권한의 메뉴 연결 및 보안 등급을 확인하고
             * 존재하지 않는 경우에만 신규 등록합니다.
             */
            const logPermission = await tx.permissions.findUnique({
                where: {
                    permission_code: LOG_PERMISSION_CODES.READ,
                },
            });

            if (
                logPermission &&
                (
                    logPermission.menu_id !== log.menu_id ||
                    logPermission.security_level !== "RESTRICTED"
                )
            ) {
                throw new Error(
                    "기존 로그 조회 상세 권한 연결 또는 보안 등급이 일치하지 않습니다."
                );
            }

            if (!logPermission) {

                await tx.permissions.create({
                    data: {
                        menu_id: log.menu_id,
                        permission_code:
                        LOG_PERMISSION_CODES.READ,
                        permission_name: "조회",
                        permission_description:
                            "웹 서버 및 예약 알림 워커 로그 조회",
                        security_level: "RESTRICTED",
                        sort_order: 10,
                        use_yn: "Y",
                    },
                });
            }

            /**
             * 7. 실제 변경 시 권한 캐시 버전 증가
             *
             * 캐시 버전 변경 실패 시 메뉴 이전 및 신규 등록도
             * 같은 트랜잭션에서 롤백됩니다.
             *
             * 반복 실행으로 기존 데이터만 확인한 경우에는
             * 캐시 버전을 증가시키지 않습니다.
             */
            const changed = Boolean(
                legacyAccount ||
                legacyRoot ||
                !existingLog ||
                !logPermission
            );

            if (changed) {
                await incrementAuthCacheVersion(tx);
            }

            /**
             * 메뉴 이전 및 초기화 결과 반환
             */
            return {
                accountMenuId: account.menu_id,
                logMenuId: log.menu_id,
                accountMigrated: legacyAccount !== null,
                legacyRootRemoved: legacyRoot !== null,
                logCreated: existingLog === null,
                logPermissionCreated: logPermission === null,
                changed,
            };
        },
        {
            maxWait: 10_000,
            timeout: 30_000,
        }
    );

    /**
     * DB 커밋 성공 이후에만 처리 결과를 출력합니다.
     */
    console.log(
        "[INIT] 시스템 관리 메뉴 정리 완료:",
        result
    );
}

/**
 * 시스템 관리 메뉴 이전 실행
 *
 * 작업 실패 시 종료 코드 설정 및 Prisma 연결 해제
 */
void main()
    .catch((error) => {

        console.error(
            "[INIT] 시스템 관리 메뉴 정리 실패:",
            error
        );

        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());