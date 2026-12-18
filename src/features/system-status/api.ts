import { createApiError } from "@/lib/api-error";
import type { SystemStatus } from "@/features/system-status/types";

/**
 * 관리자 전용 시스템 상태 조회
 */
export async function getSystemStatusApi(
    signal?: AbortSignal,
): Promise<SystemStatus> {
    // 화면 비활성화 및 요청 제한 시간 초과 시 AbortSignal로 요청을 취소할 수 있다.
    const response = await fetch("/api/system-status", {
        cache: "no-store",
        signal,
    });

    // 서버 응답에 별도 안내 문구가 없을 때 사용할 기본 오류 메시지
    const fallback = "시스템 상태를 확인할 수 없습니다.";

    // HTTP 인증·권한·서버 오류는 기존 공통 API 오류 처리 방식을 사용한다.
    if (!response.ok) {
        throw await createApiError(response, fallback);
    }

    // 서버에서 반환한 공통 응답 구조
    const result: {
        success?: boolean;
        data?: SystemStatus;
        message?: string;
    } = await response.json();

    // 정상 HTTP 응답이라도 실제 데이터가 없으면 조회 실패로 처리한다.
    if (!result.success || !result.data) {
        throw new Error(result.message || fallback);
    }

    // 관리자 패널에 필요한 시스템 상태 데이터만 반환한다.
    return result.data;
}
