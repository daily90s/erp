import type {
    Role,
    CreateRoleRequest,
    UpdateRoleRequest,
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