import { prisma } from "@/lib/prisma";
import {
    MENU_REGISTRY,
    DEFAULT_USER_ACCESS,
} from "@/features/permissions/registry";

/**
 * 메뉴 및 상세 기능 권한 자동 등록
 *
 * - 신규 메뉴 및 기능 권한 등록
 * - 기존 데이터 중복 등록 방지
 * - 관리자가 변경한 설정 유지
 * - 기존 권한 부여 정보 유지
 * - 동기화 실패 시 전체 트랜잭션 롤백
 */
export async function syncPermissionRegistry() {

    return prisma.$transaction(async (tx) => {

        // 메뉴 코드와 DB 메뉴 ID를 연결하는 Map
        const menuIds = new Map<string, number>();

        // 기능 권한 코드와 DB 권한 ID를 연결하는 Map
        const permissionIds = new Map<string, number>();

        // 신규 등록 건수
        let createdMenuCount = 0;
        let createdPermissionCount = 0;

        /**
         * 1. 메뉴 및 상세 기능 권한 동기화
         */
        for (const definition of MENU_REGISTRY) {

            // 상위 메뉴 ID 조회
            let parentMenuId: number | null = null;

            if (definition.parentMenuCode !== null) {

                const parentId = menuIds.get(
                    definition.parentMenuCode
                );

                if (parentId === undefined) {
                    throw new Error(
                        `상위 메뉴를 찾을 수 없습니다: ${definition.parentMenuCode}`
                    );
                }

                parentMenuId = parentId;
            }

            // 기존 메뉴 조회
            let menu = await tx.menus.findUnique({
                where: {
                    menu_code: definition.menuCode,
                },
            });

            // 신규 메뉴만 등록
            if (!menu) {

                menu = await tx.menus.create({
                    data: {
                        menu_code: definition.menuCode,
                        menu_name: definition.menuName,
                        menu_path: definition.menuPath,
                        parent_menu_id: parentMenuId,
                        menu_icon: definition.menuIcon,
                        sort_order: definition.sortOrder,
                        use_yn: "Y",
                    },
                });

                createdMenuCount++;
            }

            // 기존 메뉴의 경로가 소스 정의와 다르면
            // 임의 변경하지 않고 동기화를 중단합니다.
            if (menu.menu_path !== definition.menuPath) {
                throw new Error(
                    `메뉴 경로가 일치하지 않습니다: ${definition.menuCode}`
                );
            }

            // 메뉴 코드와 ID 저장
            menuIds.set(
                definition.menuCode,
                menu.menu_id
            );

            /**
             * 2. 메뉴별 상세 기능 권한 등록
             */
            for (const permission of definition.permissions) {

                let existingPermission =
                    await tx.permissions.findUnique({
                        where: {
                            permission_code: permission.code,
                        },
                    });

                // 신규 기능 권한만 등록
                if (!existingPermission) {

                    existingPermission =
                        await tx.permissions.create({
                            data: {
                                menu_id: menu.menu_id,
                                permission_code: permission.code,
                                permission_name: permission.name,
                                permission_description:
                                    permission.description ?? null,
                                sort_order: permission.sortOrder,
                                use_yn: "Y",
                            },
                        });

                    createdPermissionCount++;
                }

                // 기존 기능 권한의 소속 메뉴 변경 처리
                if (
                    existingPermission.menu_id !== menu.menu_id
                ) {
                    // 기존 사용자 관리 메뉴 ID
                    const previousUserMenuId = menuIds.get("USER");

                    // 사용자 권한 관리 메뉴 분리에 따른 권한 이전
                    const isUserRoleMigration =
                        previousUserMenuId !== undefined &&
                        existingPermission.menu_id === previousUserMenuId &&
                        definition.menuCode === "USER_ROLE_MANAGEMENT" &&
                        (
                            permission.code === "USER_ROLE_ASSIGN" ||
                            permission.code === "USER_ROLE_REMOVE"
                        );

                    if (!isUserRoleMigration) {
                        throw new Error(
                            `기능 권한의 소속 메뉴가 일치하지 않습니다: ${permission.code}`
                        );
                    }

                    // 기존 권한 ID 및 ROLE 매핑을 유지하고
                    // 소속 메뉴만 변경
                    existingPermission = await tx.permissions.update({
                        where: {
                            permission_id: existingPermission.permission_id,
                        },
                        data: {
                            menu_id: menu.menu_id,
                        },
                    });
                }

                // 기능 권한 코드와 ID 저장
                permissionIds.set(
                    permission.code,
                    existingPermission.permission_id
                );
            }
        }

        /**
         * 3. 기본 USER 권한 조회
         */
        const defaultRole = await tx.roles.findUnique({
            where: {
                role_code: "USER",
            },
            select: {
                role_id: true,
                is_system: true,
                use_yn: true,
            },
        });

        // 기본 시스템 권한이 정상적으로 존재하는지 확인
        if (
            !defaultRole ||
            !defaultRole.is_system ||
            defaultRole.use_yn !== "Y"
        ) {
            throw new Error(
                "기본 USER 권한을 사용할 수 없습니다."
            );
        }

        /**
         * 4. 기본 USER 메뉴 권한 등록
         */
        for (const menuCode of DEFAULT_USER_ACCESS.menuCodes) {

            const menuId = menuIds.get(menuCode);

            if (menuId === undefined) {
                throw new Error(
                    `기본 USER 메뉴를 찾을 수 없습니다: ${menuCode}`
                );
            }

            await tx.role_menus.upsert({
                where: {
                    role_id_menu_id: {
                        role_id: defaultRole.role_id,
                        menu_id: menuId,
                    },
                },
                update: {},
                create: {
                    role_id: defaultRole.role_id,
                    menu_id: menuId,
                },
            });
        }

        /**
         * 5. 기본 USER 상세 기능 권한 동기화
         *
         * - GENERAL 등급의 기본 조회 권한 자동 부여
         * - 기본 부여 대상에서 제외된 권한 회수
         * - 다른 ROLE의 권한 부여 정보는 유지
         */
        const defaultPermissionIds: number[] = [];

        for (
            const permissionCode of
            DEFAULT_USER_ACCESS.permissionCodes
            ) {
            const permissionId =
                permissionIds.get(permissionCode);

            if (permissionId === undefined) {
                throw new Error(
                    `기본 USER 기능 권한을 찾을 수 없습니다: ${permissionCode}`
                );
            }

            defaultPermissionIds.push(permissionId);
        }

        /**
         * 기본 USER 부여 대상에서 제외된 권한 회수
         */
        await tx.role_permissions.deleteMany({
            where: {
                role_id: defaultRole.role_id,
                permission_id: {
                    notIn: defaultPermissionIds,
                },
            },
        });

        /**
         * 기본 USER 상세 기능 권한 등록
         */
        for (const permissionId of defaultPermissionIds) {
            await tx.role_permissions.upsert({
                where: {
                    role_id_permission_id: {
                        role_id: defaultRole.role_id,
                        permission_id: permissionId,
                    },
                },
                update: {},
                create: {
                    role_id: defaultRole.role_id,
                    permission_id: permissionId,
                },
            });
        }

        /**
         * 6. 동기화 결과 반환
         */
        return {
            totalMenuCount: menuIds.size,
            totalPermissionCount: permissionIds.size,
            createdMenuCount,
            createdPermissionCount,
        };

    }, {
        maxWait: 10000,
        timeout: 30000,
    });
}