import type {
    RoleMenuConfiguration,
    SaveRoleMenusRequest,
    SaveRoleMenusResult,
} from "@/features/role-menus/types";


/**
 * 메뉴 접근 권한 API 공통 응답 타입
 */
interface ApiResponse<T> {

    success: boolean;

    message?: string;

    data?: T;
}


/**
 * 메뉴 접근 권한 API 오류
 *
 * HTTP 상태 코드를 함께 보관하여
 * 화면에서 오류 유형별 처리가 가능하도록 합니다.
 */
export class RoleMenuApiError extends Error {

    readonly status: number;

    constructor(
        message: string,
        status: number
    ) {

        super(message);

        this.name = "RoleMenuApiError";

        this.status = status;
    }
}


/**
 * 메뉴 접근 권한 공통 API 요청
 */
async function request<T>(
    url: string,
    options: RequestInit,
    fallbackMessage: string
): Promise<T> {

    const response = await fetch(
        url,
        {
            ...options,

            cache: "no-store",

            credentials: "same-origin",
        }
    );

    /**
     * JSON 응답 파싱
     */
    const result: ApiResponse<T> | null =
        await response.json().catch(() => null);

    /**
     * HTTP 및 API 응답 검증
     */
    if (
        !response.ok ||
        !result ||
        result.success !== true ||
        result.data === undefined ||
        result.data === null
    ) {

        throw new RoleMenuApiError(
            typeof result?.message === "string"
                ? result.message
                : fallbackMessage,

            response.status
        );
    }

    return result.data;
}


/**
 * 역할별 메뉴 접근 권한 조회
 *
 * GET /api/role-menus/{id}
 */
export async function fetchRoleMenuConfiguration(
    roleId: number,
    signal?: AbortSignal
): Promise<RoleMenuConfiguration> {

    return request<RoleMenuConfiguration>(
        `/api/role-menus/${roleId}`,
        {
            method: "GET",

            signal,
        },
        "메뉴 접근 권한 조회에 실패했습니다."
    );
}


/**
 * 역할별 메뉴 접근 권한 일괄 저장
 *
 * PUT /api/role-menus/{id}
 */
export async function updateRoleMenuConfiguration(
    roleId: number,
    data: SaveRoleMenusRequest
): Promise<SaveRoleMenusResult> {

    return request<SaveRoleMenusResult>(
        `/api/role-menus/${roleId}`,
        {
            method: "PUT",

            headers: {
                "Content-Type": "application/json",
            },

            body: JSON.stringify(data),
        },
        "메뉴 접근 권한 저장에 실패했습니다."
    );
}