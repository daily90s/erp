import type {
    PermissionRoleItem,
    PermissionUserItem,
    RolePermissionConfiguration,
    UserPermissionConfiguration,
    SaveRolePermissionsRequest,
    SaveUserPermissionsRequest,
    PermissionConfigurationSaveResult,
    UserPermissionConfigurationSaveResult,
} from "@/features/permissions/configuration/types";

/**
 * 상세 권한 설정 API 공통 응답 타입
 */
interface ApiResponse<T> {

    success: boolean;

    message?: string;

    data?: T;
}

/**
 * 상세 권한 설정 API 공통 요청 처리
 *
 * - JSON 응답 처리
 * - HTTP 응답 상태 확인
 * - 서버 오류 메시지 전달
 * - 조회 데이터 캐싱 방지
 */
async function requestPermissionConfiguration<T>(
    url: string,
    options: RequestInit = {}
): Promise<T> {

    const headers = new Headers(options.headers);

    if (options.body) {

        headers.set(
            "Content-Type",
            "application/json"
        );
    }

    const response = await fetch(url, {

        ...options,

        headers,

        credentials: "same-origin",

        cache: "no-store",
    });

    const result: ApiResponse<T> | null =
        await response.json().catch(() => null);

    /**
     * HTTP 및 API 응답 상태 확인
     */
    if (!response.ok || !result?.success) {

        throw new Error(
            result?.message ??
            "권한 설정 요청 처리에 실패했습니다."
        );
    }

    /**
     * 응답 데이터 확인
     */
    if (result.data === undefined) {

        throw new Error(
            "서버 응답 데이터가 존재하지 않습니다."
        );
    }

    return result.data;
}

/**
 * 역할별 상세 권한 설정 대상 목록 조회
 *
 * GET /api/permissions/roles
 */
export async function fetchPermissionConfigurationRoles(
    signal?: AbortSignal
): Promise<PermissionRoleItem[]> {

    return requestPermissionConfiguration<
        PermissionRoleItem[]
    >(
        "/api/permissions/roles",
        {
            method: "GET",
            signal,
        }
    );
}

/**
 * 선택한 역할의 상세 권한 설정 조회
 *
 * GET /api/permissions/roles/{id}
 */
export async function fetchRolePermissionConfiguration(
    roleId: number,
    signal?: AbortSignal
): Promise<RolePermissionConfiguration> {

    return requestPermissionConfiguration<
        RolePermissionConfiguration
    >(
        `/api/permissions/roles/${roleId}`,
        {
            method: "GET",
            signal,
        }
    );
}

/**
 * 역할별 상세 권한 설정 저장
 *
 * PUT /api/permissions/roles/{id}
 *
 * 변경된 상세 기능 권한만 서버로 전달합니다.
 */
export async function updateRolePermissionConfiguration(
    roleId: number,
    request: SaveRolePermissionsRequest
): Promise<PermissionConfigurationSaveResult> {

    return requestPermissionConfiguration<
        PermissionConfigurationSaveResult
    >(
        `/api/permissions/roles/${roleId}`,
        {
            method: "PUT",

            body: JSON.stringify(request),
        }
    );
}

/**
 * 사용자별 예외 권한 설정 대상 목록 조회
 *
 * GET /api/permissions/users
 */
export async function fetchPermissionConfigurationUsers(
    signal?: AbortSignal
): Promise<PermissionUserItem[]> {

    return requestPermissionConfiguration<
        PermissionUserItem[]
    >(
        "/api/permissions/users",
        {
            method: "GET",
            signal,
        }
    );
}

/**
 * 선택한 사용자의 예외 권한 설정 조회
 *
 * GET /api/permissions/users/{id}
 *
 * - 역할 기본 권한
 * - 사용자별 예외 권한
 * - 최종 적용 권한
 * - 예외 권한 ON/OFF 상태
 */
export async function fetchUserPermissionConfiguration(
    userId: number,
    signal?: AbortSignal
): Promise<UserPermissionConfiguration> {

    return requestPermissionConfiguration<
        UserPermissionConfiguration
    >(
        `/api/permissions/users/${userId}`,
        {
            method: "GET",
            signal,
        }
    );
}

/**
 * 사용자별 예외 권한 설정 저장
 *
 * PUT /api/permissions/users/{id}
 *
 * ON:
 * 변경된 상세 기능 권한만 전달합니다.
 *
 * OFF:
 * 해당 사용자의 모든 예외 권한을 삭제합니다.
 */
export async function updateUserPermissionConfiguration(
    userId: number,
    request: SaveUserPermissionsRequest
): Promise<UserPermissionConfigurationSaveResult> {

    return requestPermissionConfiguration<
        UserPermissionConfigurationSaveResult
    >(
        `/api/permissions/users/${userId}`,
        {
            method: "PUT",

            body: JSON.stringify(request),
        }
    );
}