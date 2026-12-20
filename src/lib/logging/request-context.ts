import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

export type RequestMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

/**
 * 하나의 HTTP 요청에서 공유하는 추적 정보입니다.
 * 로그인 전에는 userId가 없으며, 공통 인증 성공 후에만 설정됩니다.
 */
interface RequestContext {
    requestId: string;
    method: RequestMethod;
    route: string;
    userId?: number;
}

/** 개발 서버 모듈 갱신에도 동일한 요청 저장소를 사용합니다. */
const globalForContext = globalThis as typeof globalThis & {
    erpRequestContext?: AsyncLocalStorage<RequestContext>;
};

const storage = globalForContext.erpRequestContext ??=
    new AsyncLocalStorage<RequestContext>();

/**
 * 요청별 고유 ID를 서버에서 생성합니다.
 * 요청 헤더나 URL의 원문을 사용하지 않습니다.
 * route는 API 소스에 선언된 고정 경로 패턴이어야 합니다.
 */
export function runWithRequestContext<T>(
    method: RequestMethod,
    route: string,
    callback: () => T
): T {
    return storage.run({ requestId: randomUUID(), method, route }, callback);
}

/** 현재 요청의 추적 정보를 복사하여 반환합니다. */
export function getRequestContext(): Readonly<RequestContext> | undefined {
    const context = storage.getStore();

    return context ? { ...context } : undefined;
}

/**
 * 인증된 요청자 ID만 저장합니다.
 * 인증되지 않은 요청이나 저장소가 없는 호출에는 영향을 주지 않습니다.
 * 업무상 수정 대상 사용자의 ID와 요청자 ID를 혼동하지 않습니다.
 */
export function setRequestUserId(userId: number): void {
    const context = storage.getStore();

    if (context && context.userId === undefined &&
        Number.isSafeInteger(userId) && userId > 0) {
        context.userId = userId;
    }
}

/**
 * 프로세스 공용 연결 및 백그라운드 이벤트에는 HTTP 요청 문맥을 상속하지 않습니다.
 * 최초 연결을 요청한 사용자가 이후 모든 Redis 이벤트의 요청자로 기록되는 것을 방지합니다.
 */
export function runWithoutRequestContext<T>(callback: () => T): T {
    return storage.exit(callback);
}
