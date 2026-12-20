import { performance } from "node:perf_hooks";
import { logger } from "./logger";
import { getRequestContext, runWithRequestContext, type RequestMethod } from "./request-context";

/**
 * API Route Handler의 공통 요청 추적 래퍼입니다.
 *
 * - 각 요청마다 고유 Request ID 생성
 * - 인증 및 업무 로직의 비동기 호출 전체에 동일한 추적 정보 유지
 * - 정상 응답, 인증 실패, 입력 검증 실패의 상태 코드 및 실행 시간 기록
 * - 처리되지 않은 예외만 이 경계에서 오류 로그로 기록하고 그대로 전달
 *
 * 이미 API가 처리한 예외는 기존 catch에서 기록하므로 중복하지 않습니다.
 * 응답 본문, 쿠키, 요청 헤더, 실제 URL 및 쿼리 문자열을 기록하지 않습니다.
 * SSE처럼 장시간 유지되는 응답에는 연결 수명 로깅을 별도로 적용합니다.
 */
export function withRequestLogging<Args extends unknown[], Result extends Response>(
    method: RequestMethod,
    route: string,
    handler: (...args: Args) => Promise<Result>
): (...args: Args) => Promise<Result> {
    return (...args: Args) => runWithRequestContext(method, route, async () => {
        const startedAt = performance.now();
        let status = 500;

        try {
            const response = await handler(...args);

            status = response.status;

            // 응답 본문과 상태를 유지하고 추적용 헤더만 추가합니다.
            // 외부 응답처럼 헤더가 변경 불가능해도 기존 응답은 그대로 전달합니다.
            const requestId = getRequestContext()?.requestId;

            if (requestId) {
                try {
                    response.headers.set("X-Request-ID", requestId);
                } catch {
                    // 헤더 수정 실패가 업무 결과에 영향을 주지 않습니다.
                }
            }
            return response;
        } catch (error) {
            logger.error("처리되지 않은 API 오류", error, {
                module: "API",
                operation: "unhandled",
            });

            // 기존 Next.js 오류 처리 동작 유지
            throw error;
        } finally {
            logger.access("API 요청 처리 완료", {
                module: "API",
                status,
                durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
            });
        }
    });
}
