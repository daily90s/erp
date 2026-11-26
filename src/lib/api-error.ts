/**
 * API 요청 실패 시 사용하는 공통 오류 클래스
 *
 * HTTP 상태 코드와 오류 메시지를 함께 관리합니다.
 */
export class ApiError extends Error {
    constructor(
        public readonly status: number,
        message: string
    ) {
        super(message);

        this.name = "ApiError";
    }
}

/**
 * HTTP 상태 코드별 공통 오류 메시지
 *
 * @param status - HTTP 상태 코드
 * @returns 오류 메시지
 */
export function getApiErrorMessage(status: number): string {
    switch (status) {
        case 400:
            return "잘못된 요청입니다.";

        case 401:
            return "로그인이 필요하거나 인증이 만료되었습니다.";

        case 403:
            return "해당 작업을 수행할 권한이 없습니다.";

        case 404:
            return "요청한 정보를 찾을 수 없습니다.";

        case 409:
            return "이미 존재하거나 다른 데이터에서 사용 중인 정보입니다.";

        case 500:
            return "서버 내부 오류가 발생했습니다.";

        default:
            return "요청 처리 중 오류가 발생했습니다.";
    }
}

/**
 * API 응답의 오류를 공통 ApiError로 변환
 *
 * 인증 및 권한 오류는 공통 메시지를 우선 사용하고,
 * 그 외 오류는 서버에서 전달한 메시지를 우선 사용합니다.
 *
 * @param response - Fetch API 응답 객체
 * @param fallbackMessage - 기본 오류 메시지
 * @returns ApiError 객체
 */
export async function createApiError(
    response: Response,
    fallbackMessage: string
): Promise<ApiError> {
    let serverMessage: string | undefined;

    try {
        const result = await response.clone().json();

        if (typeof result?.message === "string") {
            serverMessage = result.message;
        }
    } catch {
        // JSON 응답이 아닌 경우 기본 오류 메시지 사용
    }

    const status = response.status;

    const message =
        status === 401 || status === 403
            ? getApiErrorMessage(status)
            : serverMessage || fallbackMessage;

    return new ApiError(status, message);
}