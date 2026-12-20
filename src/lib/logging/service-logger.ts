import { performance } from "node:perf_hooks";
import { logger } from "./logger";
import { getRequestContext } from "./request-context";

/**
 * 서버 서비스의 모듈 외부 호출을 추적합니다.
 *
 * 요청 문맥과 DEBUG 레벨이 활성화된 경우에만 시작, 종료 및 소요 시간을 기록합니다.
 * 업무 인자 및 반환 데이터는 기록하지 않으며, 예외는 기존 API 처리기로 전달합니다.
 * 내부 함수 호출 및 별도 워커의 유휴 작업에 대한 로그를 반복 생성하지 않습니다.
 */
export function withServiceLogging<Args extends unknown[], Result>(
    module: string,
    operation: string,
    handler: (...args: Args) => Promise<Result>
): (...args: Args) => Promise<Result> {
    return (...args: Args) => {
        if (!getRequestContext() || !logger.isDebugEnabled()) {
            return handler(...args);
        }

        return (async () => {
            const startedAt = performance.now();

            logger.debug("서비스 실행 시작", { module, operation });

            try {
                const result = await handler(...args);

                logger.debug("서비스 실행 완료", {
                    module,
                    operation,
                    durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
                });

                return result;
            } catch (error) {
                // 원본 오류는 API 또는 기존 오류 처리 경계에서 한 번 기록합니다.
                logger.debug("서비스 실행 실패", {
                    module,
                    operation,
                    durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
                });

                throw error;
            }
        })();
    };
}
