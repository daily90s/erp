import { prisma } from "@/lib/database/prisma";
import type { Prisma } from "@/generated/prisma/client";

/**
 * 변경된 역할의 영향을 받는 사용자 조회
 *
 * - 해당 역할을 직접 부여받은 사용자 조회
 * - 해당 역할을 상속받는 역할의 사용자 조회
 * - 다단계 역할 상속 관계 반영
 * - 순환 참조 및 중복 역할 탐색 방지
 * - 사용자 ID 중복 제거
 * - Prisma 트랜잭션 내부에서도 사용 가능
 *
 * 상세 권한 변경, 업무 권한 사용 상태 변경,
 * 권한 상속 관계 변경 시 실시간 권한 갱신 대상 조회에 사용합니다.
 *
 * 비활성 역할 및 사용자도 조회 대상에 포함하여
 * 권한 변경 영향 대상의 누락을 방지합니다.
 *
 * 실제 Redis 이벤트 발행 및 SSE 전송은
 * 해당 함수를 호출하는 서비스 또는 API에서 별도로 처리합니다.
 *
 * @param roleId 변경된 역할 ID
 * @param db Prisma DB 또는 트랜잭션 객체
 * @returns 영향을 받는 사용자 ID 목록
 */
export async function getAffectedPermissionUserIds(
    roleId: number,
    db: Prisma.TransactionClient = prisma
): Promise<number[]> {

    /**
     * 전체 역할 상속 관계 조회
     *
     * role_id: 다른 역할을 상속받는 역할 ID
     * inherited_role_id: 상속 대상 역할 ID
     *
     * 비활성 역할의 기존 상속 관계도 포함합니다.
     */
    const inheritances =
        await db.role_inheritances.findMany({
            select: {
                role_id: true,
                inherited_role_id: true,
            },
        });

    /**
     * 역방향 역할 상속 관계 Map 생성
     *
     * Key: 상속 대상 역할 ID
     * Value: 해당 역할을 상속받는 역할 ID 목록
     *
     * 변경된 역할을 기준으로 해당 역할에 의존하는
     * 상위 역할들을 탐색하기 위해 사용합니다.
     */
    const reverseInheritanceMap =
        new Map<number, number[]>();

    /**
     * 전체 상속 관계를 역방향 Map으로 변환
     */
    for (const inheritance of inheritances) {

        /**
         * 현재 역할을 상속받는 기존 역할 목록 조회
         *
         * 등록된 목록이 없는 경우 빈 배열 생성
         */
        const dependentRoleIds =
            reverseInheritanceMap.get(
                inheritance.inherited_role_id
            ) ?? [];

        /**
         * 해당 역할을 상속받는 역할 ID 추가
         */
        dependentRoleIds.push(
            inheritance.role_id
        );

        /**
         * 역방향 상속 관계 Map에 저장
         */
        reverseInheritanceMap.set(
            inheritance.inherited_role_id,
            dependentRoleIds
        );
    }

    /**
     * 권한 변경의 영향을 받는 역할 ID 집합
     *
     * Set을 사용하여 동일한 역할의 중복 등록 및
     * 순환 참조에 의한 반복 탐색을 방지합니다.
     */
    const affectedRoleIds = new Set<number>();

    /**
     * 변경된 역할을 상속하는 역할 역방향 재귀 탐색
     *
     * 직접 상속 관계뿐만 아니라
     * 다단계 간접 상속 관계까지 탐색합니다.
     *
     * @param currentRoleId 현재 탐색 중인 역할 ID
     */
    function collectAffectedRole(
        currentRoleId: number
    ): void {

        /**
         * 이미 탐색한 역할인지 확인
         *
         * 중복 탐색 및 순환 참조 방지
         */
        if (
            affectedRoleIds.has(
                currentRoleId
            )
        ) {
            return;
        }

        /**
         * 현재 역할을 영향 대상에 추가
         */
        affectedRoleIds.add(currentRoleId);

        /**
         * 현재 역할을 상속받는 역할 목록 조회
         */
        const dependentRoleIds =
            reverseInheritanceMap.get(
                currentRoleId
            ) ?? [];

        /**
         * 상속받는 역할을 대상으로 재귀 탐색
         *
         * 더 이상 상속받는 역할이 없을 때까지
         * 반복하여 영향 대상 역할을 수집합니다.
         */
        for (const dependentRoleId of dependentRoleIds) {

            collectAffectedRole(
                dependentRoleId
            );
        }
    }

    /**
     * 변경된 역할부터 역방향 상속 탐색 시작
     *
     * 변경된 역할 자체도 영향 대상에 포함합니다.
     */
    collectAffectedRole(roleId);

    /**
     * 영향받는 역할을 직접 보유한 사용자 조회
     *
     * 변경된 역할을 직접 부여받은 사용자와
     * 해당 역할을 간접적으로 상속받은 사용자를
     * 모두 조회합니다.
     *
     * 이벤트 전달 대상 식별에 필요한
     * 사용자 ID만 조회합니다.
     */
    const userRoles = await db.user_roles.findMany({
        where: {
            role_id: {
                in: Array.from(
                    affectedRoleIds
                ),
            },
        },
        select: {
            user_id: true,
        },
    });

    /**
     * 영향받는 사용자 ID 목록 반환
     *
     * 한 사용자가 여러 영향 대상 역할을
     * 동시에 보유할 수 있으므로 Set을 사용하여
     * 사용자 ID 중복을 제거합니다.
     *
     * 영향받는 사용자가 없는 경우 빈 배열을 반환합니다.
     */
    return Array.from(
        new Set(
            userRoles.map(
                (userRole) => userRole.user_id
            )
        )
    );
}