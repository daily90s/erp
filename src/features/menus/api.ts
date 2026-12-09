import type {
    Menu,
    CreateMenuInput,
    UpdateMenuInput,
} from "@/features/menus/types";

/**
 * 메뉴 관리 API 응답 타입
 */
interface MenuApiResponse<T> {
    success: boolean;
    data?: T;
    code?: string;
    message?: string;
}

/**
 * 메뉴 관리 클라이언트 API 오류
 */
export class MenuApiError extends Error {

    constructor(
        message: string,
        public readonly status: number,
        public readonly code?: string
    ) {
        super(message);
        this.name = "MenuApiError";
    }
}

/**
 * 메뉴 관리 공통 API 응답 처리
 */
async function handleResponse<T>(
    response: Response,
    defaultMessage: string
): Promise<T> {

    let result: MenuApiResponse<T>;

    try {

        result = await response.json();

    } catch {

        throw new MenuApiError(
            defaultMessage,
            response.status
        );
    }

    if (
        !response.ok ||
        !result.success ||
        result.data === undefined
    ) {
        throw new MenuApiError(
            result.message || defaultMessage,
            response.status,
            result.code
        );
    }

    return result.data;
}

/**
 * 전체 메뉴 목록 조회
 *
 * GET /api/menus
 */
export async function getMenusApi(
    signal?: AbortSignal
): Promise<Menu[]> {

    const response = await fetch(
        "/api/menus",
        {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal,
        }
    );

    return handleResponse<Menu[]>(
        response,
        "메뉴 목록 조회에 실패했습니다."
    );
}

/**
 * 메뉴 상세 조회
 *
 * GET /api/menus/[id]
 */
export async function getMenuApi(
    menuId: number,
    signal?: AbortSignal
): Promise<Menu> {

    const response = await fetch(
        `/api/menus/${menuId}`,
        {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal,
        }
    );

    return handleResponse<Menu>(
        response,
        "메뉴 상세 조회에 실패했습니다."
    );
}

/**
 * 메뉴 등록
 *
 * POST /api/menus
 */
export async function createMenuApi(
    input: CreateMenuInput
): Promise<Menu> {

    const response = await fetch(
        "/api/menus",
        {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(input),
        }
    );

    return handleResponse<Menu>(
        response,
        "메뉴 등록에 실패했습니다."
    );
}

/**
 * 메뉴 정보 및 상태 수정
 *
 * PUT /api/menus/[id]
 */
export async function updateMenuApi(
    menuId: number,
    input: UpdateMenuInput
): Promise<Menu> {

    const response = await fetch(
        `/api/menus/${menuId}`,
        {
            method: "PUT",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(input),
        }
    );

    return handleResponse<Menu>(
        response,
        "메뉴 수정에 실패했습니다."
    );
}