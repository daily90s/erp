import type {
    Role,
    CreateRoleRequest,
    UpdateRoleRequest,
    RoleInheritanceResponse,
    SaveRoleInheritancesRequest,
} from "./types";

/**
 * 권한 목록 조회
 */
export async function getRolesApi(): Promise<Role[]> {
    const response = await fetch("/api/roles");

    if (!response.ok) {
        throw new Error("권한 목록 조회에 실패했습니다.");
    }

    const result = await response.json();

    if (!result.success) {
        throw new Error(result.message ?? "권한 목록 조회에 실패했습니다.");
    }

    return result.data;
}

/**
 * 권한 상세 정보 조회 API 호출
 *
 * @param roleId 조회할 권한 ID
 */
export async function getRoleByIdApi(
    roleId: number
): Promise<Role> {
    const response = await fetch(`/api/roles/${roleId}`, {
        method: "GET",
        cache: "no-store",
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ?? "권한 상세 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 권한 등록
 */
export async function createRoleApi(
    data: CreateRoleRequest
): Promise<Role> {
    const response = await fetch("/api/roles", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message ?? "권한 등록에 실패했습니다.");
    }

    return result.data;
}

/**
 * 권한 수정
 */
export async function updateRoleApi(
    roleId: number,
    data: UpdateRoleRequest
): Promise<Role> {
    const response = await fetch(`/api/roles/${roleId}`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message ?? "권한 수정에 실패했습니다.");
    }

    return result.data;
}

/**
 * 권한 삭제 API 호출
 */
export async function deleteRoleApi(
    roleId: number
): Promise<void> {
    const response = await fetch(`/api/roles/${roleId}`, {
        method: "DELETE",
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ?? "권한 삭제에 실패했습니다."
        );
    }
}

/**
 * 권한 상속 목록 조회 API 호출
 *
 * - 상속 가능 권한 목록 조회
 * - 현재 상속 권한 목록 조회
 *
 * @param roleId 현재 선택한 권한 ID
 */
export async function getRoleInheritancesApi(
    roleId: number
): Promise<RoleInheritanceResponse> {

    const response = await fetch(
        `/api/roles/${roleId}/inheritances`,
        {
            method: "GET",
            cache: "no-store",
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ??
            "권한 상속 목록 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 권한 상속 관계 일괄 저장 API 호출
 *
 * @param roleId 상속 설정 대상 권한 ID
 * @param originalRoleIds 최초 조회한 상속 권한 ID 목록
 * @param targetRoleIds 최종 저장할 상속 권한 ID 목록
 */
export async function saveRoleInheritancesApi(
    roleId: number,
    originalRoleIds: number[],
    targetRoleIds: number[]
): Promise<void> {

    const data: SaveRoleInheritancesRequest = {
        original_role_ids: originalRoleIds,
        target_role_ids: targetRoleIds,
    };

    const response = await fetch(
        `/api/roles/${roleId}/inheritances`,
        {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(data),
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message ??
            "권한 상속 설정 저장에 실패했습니다."
        );
    }
}