import {
    createApiError,
} from "@/lib/api-error";

import type {
    CodeInput,
    CommonCodeGroup,
    GroupInput,
} from "./types";

/**
 * API 공통 요청 및 응답 처리. 관리 오류는 기존 ApiError 체계로 전달한다.
 */
async function request<T>(
    path: string,
    method = "GET",
    input?: GroupInput | CodeInput,
    signal?: AbortSignal
): Promise<T> {

    // 최신 공통코드 조회를 위해 브라우저 캐시 사용을 제한합니다.
    const response = await fetch("/api/common-codes" + path, {
        method,
        cache: "no-store",
        signal,
        ...(input ? {
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(input)
        } : {}),
    });

    // HTTP 오류는 공통 API 오류 구조로 변환
    if (!response.ok) {
        throw await createApiError(
            response,
            "공통코드를 처리하지 못했습니다."
        );
    }

    // HTTP 응답과 별도로 업무 처리 성공 여부 확인
    const body = await response.json() as {
        success: boolean;
        data: T;
        message?: string
    };
    if (!body.success) {
        throw new Error(
            body.message ?? "공통코드를 처리하지 못했습니다."
        );
    }
    return body.data;
}

/**
 * 일반 업무 화면에서 사용하는 일괄 조회.
 */
export function getCommonCodesApi(
    signal?: AbortSignal
) {
    return request<CommonCodeGroup[]>("", "GET", undefined, signal);
}

/**
 * 공통코드 관리용 그룹 및 상세코드 목록 조회
 */
export function getCodeManagementApi(
    signal?: AbortSignal
) {
    return request<CommonCodeGroup[]>("/groups", "GET", undefined, signal);
}

/**
 * 코드 그룹 등록 및 수정
 *
 * 식별값이 없으면 POST, 있으면 PUT 요청을 전송합니다.
 */
export function saveCodeGroupApi(
    input: GroupInput,
    id?: number
) {
    return request<unknown>(
        id === undefined ? "/groups" : "/groups/" + id,
        id === undefined ? "POST" : "PUT",
        input
    );
}

/**
 * 상세코드 등록 및 수정
 *
 * 식별값이 없으면 POST, 있으면 PUT 요청을 전송합니다.
 */
export function saveCommonCodeApi(
    input: CodeInput,
    id?: number
) {
    return request<unknown>(
        id === undefined ? "/codes" : "/codes/" + id,
        id === undefined ? "POST" : "PUT",
        input
    );
}

/**
 * 식별값에 해당하는 사용자 정의 코드 또는 그룹 삭제.
 */
export function deleteCodeApi(
    kind: "groups" | "codes",
    id: number
) {
    return request<null>("/" + kind + "/" + id, "DELETE");
}
