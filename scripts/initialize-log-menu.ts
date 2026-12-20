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

/**
 * 시스템 로그 관리 메뉴 초기화 설정
 */
const LOG_MENU_PATH = "/logs";

/**
 * 시스템 로그 관리 메뉴 및 상세 권한 초기화
 *
 * - 기존 SYS 메뉴 체계를 기준으로 신규 메뉴 등록
 * - 기존 메뉴 및 상세 권한 설정 유지
 * - 메뉴 코드, 명칭 및 경로 중복 검사
 * - 공통 권한 변경 Lock을 통한 동시 변경 방지
 * - 실제 변경 발생 시 인증·권한 캐시 버전 증가
 * - 반복 실행 시 중복 데이터 생성 방지
 *
 * 기존 업무 메뉴 및 역할 매핑은 변경하지 않습니다.
 */
async function initializeLogMenu() {

    console.log(
        "[INIT] 로그 관리 메뉴 초기화 시작"
    );

    const result = await prisma.$transaction(
        async (tx) => {

            /**
             * 1. 공통 권한 변경 Lock 획득
             *
             * 메뉴 및 상세 권한 변경 작업과의
             * 동시 접근을 방지합니다.
             */
            await lockAdminRole(tx);

            /**
             * 2. 시스템 관리 상위 메뉴 확인
             *
             * 현재 ERP에서 사용하는 SYS 메뉴를 기준으로
             * 로그 관리 메뉴를 하위에 등록합니다.
             */
            const parentMenu =
                await tx.menus.findUnique({
                    where: {
                        menu_code: "SYS",
                    },
                    select: {
                        menu_id: true,
                        use_yn: true,
                    },
                });

            if (
                !parentMenu ||
                parentMenu.use_yn !== "Y"
            ) {
                throw new Error(
                    "활성 시스템 관리 메뉴를 찾을 수 없습니다."
                );
            }

            /**
             * 3. 기존 로그 관리 메뉴 확인
             */
            const existingMenu =
                await tx.menus.findUnique({
                    where: {
                        menu_code: LOG_MENU_CODE,
                    },
                });

            /**
             * 기존 메뉴 코드에 연결된 경로 및
             * 상위 메뉴의 일치 여부 확인
             */
            if (
                existingMenu &&
                (
                    existingMenu.menu_path !== LOG_MENU_PATH ||
                    existingMenu.parent_menu_id !== parentMenu.menu_id
                )
            ) {
                throw new Error(
                    "로그 관리 메뉴의 기존 연결 정보가 일치하지 않습니다."
                );
            }

            /**
             * 동일 경로를 사용하는 다른 메뉴 확인
             */
            const duplicatePath =
                await tx.menus.findUnique({
                    where: {
                        menu_path: LOG_MENU_PATH,
                    },
                    select: {
                        menu_code: true,
                    },
                });

            if (
                duplicatePath &&
                duplicatePath.menu_code !== LOG_MENU_CODE
            ) {
                throw new Error(
                    "로그 관리 메뉴 경로가 중복됩니다."
                );
            }

            /**
             * 동일 상위 메뉴에 등록된
             * 메뉴 명칭 중복 여부 확인
             */
            if (!existingMenu) {

                const duplicateName =
                    await tx.menus.findFirst({
                        where: {
                            parent_menu_id:
                            parentMenu.menu_id,
                            menu_name: "로그 관리",
                        },
                        select: {
                            menu_id: true,
                        },
                    });

                if (duplicateName) {
                    throw new Error(
                        "로그 관리 메뉴명이 중복됩니다."
                    );
                }
            }

            /**
             * 4. 로그 관리 메뉴 등록
             *
             * 기존 메뉴가 존재하는 경우
             * 관리자 설정을 유지합니다.
             */
            const menu =
                existingMenu ??
                await tx.menus.create({
                    data: {
                        parent_menu_id:
                        parentMenu.menu_id,
                        menu_code: LOG_MENU_CODE,
                        menu_name: "로그 관리",
                        menu_path: LOG_MENU_PATH,
                        menu_icon: "FileText",
                        sort_order: 90,
                        use_yn: "Y",
                    },
                });

            /**
             * 5. 기존 로그 조회 상세 권한 확인
             */
            const existingPermission =
                await tx.permissions.findUnique({
                    where: {
                        permission_code:
                        LOG_PERMISSION_CODES.READ,
                    },
                    select: {
                        permission_id: true,
                        menu_id: true,
                    },
                });

            /**
             * 상세 권한이 다른 메뉴에 연결된 경우
             * 잘못된 권한 연결로 판단하여 작업을 중단합니다.
             */
            if (
                existingPermission &&
                existingPermission.menu_id !== menu.menu_id
            ) {
                throw new Error(
                    "로그 조회 상세 권한의 메뉴 연결이 일치하지 않습니다."
                );
            }

            /**
             * 6. 로그 조회 상세 권한 등록
             *
             * 서버 로그에는 시스템 운영 정보가 포함되므로
             * RESTRICTED 보안 등급을 적용합니다.
             */
            if (!existingPermission) {

                await tx.permissions.create({
                    data: {
                        menu_id: menu.menu_id,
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
             * 7. 인증·권한 캐시 버전 증가
             *
             * 메뉴 또는 상세 권한이 실제로 생성된 경우에만
             * 동일 트랜잭션에서 캐시 버전을 증가시킵니다.
             *
             * 기존 데이터만 확인한 경우에는
             * 불필요한 캐시 무효화를 수행하지 않습니다.
             */
            const isMenuCreated =
                existingMenu === null;

            const isPermissionCreated =
                existingPermission === null;

            if (
                isMenuCreated ||
                isPermissionCreated
            ) {
                await incrementAuthCacheVersion(tx);
            }

            /**
             * 트랜잭션 처리 결과 반환
             */
            return {
                menuId: menu.menu_id,
                menuCode: menu.menu_code,
                isMenuCreated,
                isPermissionCreated,
            };
        },
        {
            maxWait: 10_000,
            timeout: 30_000,
        }
    );

    /**
     * 트랜잭션 완료 이후 초기화 결과 출력
     */
    console.log(
        "[INIT] 메뉴 코드:",
        result.menuCode
    );

    console.log(
        "[INIT] 메뉴 ID:",
        result.menuId
    );

    console.log(
        "[INIT] 신규 메뉴 등록:",
        result.isMenuCreated ? "등록 완료" : "기존 데이터 유지"
    );

    console.log(
        "[INIT] 신규 상세 권한 등록:",
        result.isPermissionCreated ? "등록 완료" : "기존 데이터 유지"
    );

    console.log(
        "[INIT] 로그 관리 메뉴 초기화 완료"
    );
}

/**
 * 초기화 스크립트 실행
 *
 * - 오류 발생 시 프로세스 종료 코드 설정
 * - 작업 완료 여부와 관계없이 Prisma 연결 해제
 */
async function main() {

    try {

        await initializeLogMenu();

    } catch (error) {

        console.error(
            "[INIT] 로그 관리 메뉴 초기화 실패:",
            error
        );

        process.exitCode = 1;

    } finally {

        await prisma.$disconnect();
    }
}

void main();