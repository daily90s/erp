import type {
    User,
    UserManagementRow,
    UpdateUserRequest,
} from "./types";

/**
 * 사용자 목록 조회 API
 *
 * @returns 사용자 목록 및 소속 사원, 권한 정보
 */
export async function getUsersApi(): Promise<User[]> {

    const response = await fetch("/api/users");

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "사용자 목록 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 사용자 관리 화면의 전체 사원 및 연결 계정 조회 API
 *
 * - 기존 getUsersApi의 계정 목록 반환 구조는 유지
 * - 미가입 사원 역시 조회하며 account는 null로 반환
 */
export async function getUserManagementRowsApi(): Promise<UserManagementRow[]> {
    const response = await fetch("/api/users?view=employees", {
        cache: "no-store",
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "사용자 관리 목록 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 사용자 정보 수정 API
 *
 * @param userId - 수정할 사용자 ID
 * @param data - 사용자 수정 정보
 * @returns 수정된 사용자 정보
 */
export async function updateUserApi(
    userId: number,
    data: UpdateUserRequest
): Promise<User> {

    const response = await fetch(`/api/users/${userId}`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            result.message || "사용자 수정에 실패했습니다."
        );
    }

    return result.data;
}
