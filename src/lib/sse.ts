/**
 * SSE 이벤트 데이터
 */
export interface SseEvent {
    type: string;
    data: unknown;
}

/**
 * 개별 SSE 연결 정보
 *
 * onClose:
 * SSE 연결 종료 시 호출할 콜백 함수입니다.
 *
 * 연결 관리 모듈 외부에서 생성한
 * Heartbeat 타이머 및 이벤트 리스너 등의
 * 리소스를 함께 정리하기 위해 사용합니다.
 */
interface SseConnection {
    connectionId: string;
    userId: number;
    expiresAt: number;
    controller: ReadableStreamDefaultController<Uint8Array>;
    expirationTimer: ReturnType<typeof setTimeout> | null;
    onClose?: () => void;
}

/**
 * SSE 연결 관리 타입
 *
 * 사용자 ID별로 여러 연결을 관리한다.
 *
 * Map<
 *     사용자 ID,
 *     Map<연결 ID, SSE 연결 정보>
 * >
 */
type SseConnectionMap = Map<
    number,
    Map<string, SseConnection>
>;

/**
 * Hot Reload로 인한 SSE 연결 관리 객체
 * 중복 생성을 방지하기 위한 전역 객체
 */
const globalForSse = globalThis as unknown as {
    sseConnections: SseConnectionMap | undefined;
};

/**
 * SSE 연결 관리 객체
 */
const connections =
    globalForSse.sseConnections ??
    new Map<number, Map<string, SseConnection>>();

globalForSse.sseConnections = connections;

/**
 * SSE 메시지 인코더
 */
const encoder = new TextEncoder();

/**
 * SSE 이벤트 메시지 생성
 *
 * SSE 표준 메시지 형식에 맞춰 변환한다.
 */
function encodeSseEvent(event: SseEvent): Uint8Array {
    if (!event.type || /[\r\n]/.test(event.type)) {
        throw new Error(
            "유효하지 않은 SSE 이벤트 유형입니다."
        );
    }

    const data = JSON.stringify(event.data);

    if (data === undefined) {
        throw new Error(
            "SSE 이벤트 데이터를 변환할 수 없습니다."
        );
    }

    return encoder.encode(
        `event: ${event.type}\n` +
        `data: ${data}\n\n`
    );
}

/**
 * 개별 SSE 연결 해제
 *
 * - 연결 관리 객체에서 제거
 * - JWT 만료 타이머 제거
 * - 사용자 연결이 모두 종료되면 사용자 정보 제거
 * - 종료 콜백을 통한 외부 리소스 정리
 * - 응답 스트림 종료
 *
 * 연결 관리 객체에서 먼저 제거하여
 * 동일한 연결에 대한 중복 종료 처리를 방지합니다.
 *
 * 종료 콜백에서 다시 연결 해제 함수를 호출하더라도
 * 이미 연결 관리 객체에서 제거된 상태이므로
 * 동일한 연결에 대한 종료 작업은 반복되지 않습니다.
 */
export function removeSseConnection(
    userId: number,
    connectionId: string
): void {
    const userConnections = connections.get(userId);

    if (!userConnections) {
        return;
    }

    const connection = userConnections.get(connectionId);

    if (!connection) {
        return;
    }

    /**
     * 연결 관리 객체에서 먼저 제거
     *
     * 종료 콜백 실행 이전에 연결을 제거하여
     * 중복 종료 및 재귀 호출을 방지합니다.
     */
    userConnections.delete(connectionId);

    /**
     * JWT 만료 타이머 제거
     */
    if (connection.expirationTimer !== null) {
        clearTimeout(connection.expirationTimer);

        connection.expirationTimer = null;
    }

    /**
     * 해당 사용자의 연결이 모두 종료된 경우
     * 사용자별 연결 관리 객체 제거
     */
    if (userConnections.size === 0) {
        connections.delete(userId);
    }

    /**
     * SSE 연결 종료 콜백 실행
     *
     * SSE API에서 관리하는 Heartbeat 타이머와
     * 요청 종료 이벤트 리스너를 즉시 정리합니다.
     *
     * JWT 만료, 메시지 전송 실패 또는
     * 서버에서 강제로 연결을 종료하는 경우에도
     * 동일한 리소스 정리 정책을 적용합니다.
     *
     * 종료 콜백에서 오류가 발생하더라도
     * 응답 스트림 종료 작업은 계속 수행합니다.
     */
    try {
        connection.onClose?.();

    } catch (error) {
        console.error(
            "[SSE] 연결 종료 콜백 처리 오류:",
            error
        );
    }

    /**
     * SSE 응답 스트림 종료
     */
    try {
        connection.controller.close();

    } catch {
        // 이미 종료된 스트림은 별도로 처리하지 않는다.
    }
}

/**
 * 개별 SSE 연결에 메시지 전달
 *
 * JWT 만료 여부 및 스트림 상태를 확인한다.
 */
function sendSseMessage(
    connection: SseConnection,
    message: Uint8Array
): boolean {
    // JWT 만료 여부 확인
    if (connection.expiresAt <= Date.now()) {
        removeSseConnection(
            connection.userId,
            connection.connectionId
        );

        return false;
    }

    try {
        /**
         * 메시지를 정상적으로 소비하지 못하는 연결에
         * 데이터가 계속 누적되는 것을 방지한다.
         */
        const desiredSize =
            connection.controller.desiredSize;

        if (desiredSize === null || desiredSize <= 0) {
            removeSseConnection(
                connection.userId,
                connection.connectionId
            );

            return false;
        }

        connection.controller.enqueue(message);

        return true;

    } catch {
        // 종료되었거나 사용할 수 없는 연결 제거
        removeSseConnection(
            connection.userId,
            connection.connectionId
        );

        return false;
    }
}

/**
 * SSE 연결 등록
 *
 * 동일 사용자의 여러 브라우저 및 탭 연결을 허용한다.
 *
 * 연결 종료 콜백을 함께 등록하여
 * 연결 관리 모듈 외부에서 생성한 리소스도
 * 연결 종료 시 즉시 정리할 수 있도록 합니다.
 *
 * onClose는 선택적 매개변수로 정의하여
 * 기존 연결 등록 함수와의 호환성을 유지합니다.
 *
 * @param userId 연결 사용자 ID
 * @param expiresAt JWT 만료 시간(ms)
 * @param controller SSE 응답 스트림 컨트롤러
 * @param onClose 연결 종료 시 실행할 콜백 함수
 * @returns 생성된 SSE 연결 ID
 */
export function registerSseConnection(
    userId: number,
    expiresAt: number,
    controller: ReadableStreamDefaultController<Uint8Array>,
    onClose?: () => void
): string {
    const remainingTime = expiresAt - Date.now();

    // JWT 만료 여부 확인
    if (
        !Number.isSafeInteger(expiresAt) ||
        remainingTime <= 0 ||
        remainingTime > 2147483647
    ) {
        throw new Error(
            "유효하지 않은 SSE 연결 만료 시간입니다."
        );
    }

    // 개별 연결 식별자 생성
    const connectionId = crypto.randomUUID();

    // 사용자별 연결 관리 객체 생성
    let userConnections = connections.get(userId);

    if (!userConnections) {
        userConnections = new Map<string, SseConnection>();

        connections.set(userId, userConnections);
    }

    /**
     * SSE 연결 정보 생성
     *
     * 연결 종료 시 실행할 콜백 함수를
     * 개별 연결 정보와 함께 저장합니다.
     */
    const connection: SseConnection = {
        connectionId,
        userId,
        expiresAt,
        controller,
        expirationTimer: null,
        onClose,
    };

    // SSE 연결 등록
    userConnections.set(connectionId, connection);

    /**
     * JWT 만료 시 SSE 연결 자동 종료
     *
     * 공통 연결 해제 함수를 사용하므로
     * JWT 만료 타이머뿐만 아니라
     * 연결 종료 콜백에 등록된 외부 리소스도
     * 함께 정리됩니다.
     */
    connection.expirationTimer = setTimeout(() => {
        removeSseConnection(userId, connectionId);
    }, remainingTime);

    /**
     * JWT 만료 타이머로 인한
     * Node.js 프로세스 종료 방해 방지
     */
    connection.expirationTimer.unref();

    return connectionId;
}

/**
 * 특정 SSE 연결에 이벤트 전달
 *
 * 동일 사용자의 여러 연결 중
 * 지정된 연결에만 이벤트를 전달한다.
 */
export function sendSseEventToConnection(
    userId: number,
    connectionId: string,
    event: SseEvent
): boolean {
    const connection = connections
        .get(userId)
        ?.get(connectionId);

    if (!connection) {
        return false;
    }

    return sendSseMessage(
        connection,
        encodeSseEvent(event)
    );
}

/**
 * 특정 사용자의 모든 SSE 연결에 이벤트 전달
 *
 * @returns 메시지가 전달된 연결 수
 */
export function sendSseEventToUser(
    userId: number,
    event: SseEvent
): number {
    const userConnections = connections.get(userId);

    if (!userConnections) {
        return 0;
    }

    const message = encodeSseEvent(event);

    let sentCount = 0;

    for (const connection of userConnections.values()) {
        if (sendSseMessage(connection, message)) {
            sentCount++;
        }
    }

    return sentCount;
}

/**
 * 전체 SSE 연결에 이벤트 전달
 *
 * @returns 메시지가 전달된 연결 수
 */
export function broadcastSseEvent(
    event: SseEvent
): number {
    const message = encodeSseEvent(event);

    let sentCount = 0;

    for (const userConnections of connections.values()) {
        for (const connection of userConnections.values()) {
            if (sendSseMessage(connection, message)) {
                sentCount++;
            }
        }
    }

    return sentCount;
}

/**
 * SSE Heartbeat 메시지 전달
 *
 * SSE 주석 형식을 사용하여 연결을 유지한다.
 *
 * 브라우저의 일반 이벤트 리스너에는 전달되지 않는다.
 */
export function sendSseHeartbeat(
    userId: number,
    connectionId: string
): boolean {
    const connection = connections
        .get(userId)
        ?.get(connectionId);

    if (!connection) {
        return false;
    }

    return sendSseMessage(
        connection,
        encoder.encode(": heartbeat\n\n")
    );
}

/**
 * 특정 사용자의 모든 SSE 연결 종료
 *
 * 계정 비활성화 등의 처리에 활용한다.
 */
export function disconnectSseUser(
    userId: number
): void {
    const userConnections = connections.get(userId);

    if (!userConnections) {
        return;
    }

    for (const connectionId of userConnections.keys()) {
        removeSseConnection(userId, connectionId);
    }
}

/**
 * 현재 SSE 연결 사용자 수 조회
 */
export function getSseUserCount(): number {
    return connections.size;
}

/**
 * 현재 전체 SSE 연결 수 조회
 */
export function getSseConnectionCount(): number {
    let count = 0;

    for (const userConnections of connections.values()) {
        count += userConnections.size;
    }

    return count;
}