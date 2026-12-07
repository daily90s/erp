import type {
    UserRoleUser,
    UserRole,
    UserAssignedRole,
} from "./types";

/**
 * 사용자 권한 관리 대상 사용자 목록 조회
 *
 * GET /api/user-roles/users
 *
 * @returns 사용자 기본정보 및 직접 부여된 권한 수
 */
export async function getUserRoleUsersApi(): Promise<UserRoleUser[]> {

    const response = await fetch(
        "/api/user-roles/users",
        {
            method: "GET",
            cache: "no-store",
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ||
            "사용자 목록 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 부여 가능 권한 목록 조회
 *
 * GET /api/user-roles/roles
 *
 * @returns 부여 가능한 활성 권한 목록
 */
export async function getAssignableRolesApi(): Promise<UserRole[]> {

    const response = await fetch(
        "/api/user-roles/roles",
        {
            method: "GET",
            cache: "no-store",
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ||
            "부여 가능 권한 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 사용자에게 직접 부여된 권한 목록 조회
 *
 * GET /api/users/{id}/roles
 *
 * @param userId 조회 대상 사용자 ID
 * @returns 사용자 보유 권한 목록
 */
export async function getUserRolesApi(
    userId: number
): Promise<UserAssignedRole[]> {

    const response = await fetch(
        `/api/users/${userId}/roles`,
        {
            method: "GET",
            cache: "no-store",
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ||
            "사용자 보유 권한 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 사용자 권한 변경사항 일괄 저장
 *
 * PUT /api/users/{id}/roles
 *
 * @param userId 대상 사용자 ID
 * @param originalRoleIds 변경 전 권한 ID 목록
 * @param targetRoleIds 변경 후 권한 ID 목록
 */
export async function saveUserRolesApi(
    userId: number,
    originalRoleIds: number[],
    targetRoleIds: number[]
): Promise<void> {

    const response = await fetch(
        `/api/users/${userId}/roles`,
        {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                original_role_ids: originalRoleIds,
                target_role_ids: targetRoleIds,
            }),
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ||
            "사용자 권한 저장에 실패했습니다."
        );
    }
}