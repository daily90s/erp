import { getAuthenticatedUser } from "@/lib/api-auth";
import { initializeErpEventSubscriber } from "@/lib/events";
import {
    registerSseConnection,
    removeSseConnection,
    sendSseEventToConnection,
    sendSseHeartbeat,
} from "@/lib/sse";

/**
 * Node.js 런타임 사용
 */
export const runtime = "nodejs";

/**
 * SSE 응답 캐싱 방지
 */
export const dynamic = "force-dynamic";

/**
 * SSE Heartbeat 전송 주기 (30초)
 */
const HEARTBEAT_INTERVAL = 30000;

/**
 * Redis 이벤트 구독 초기화 최대 대기시간 (5초)
 */
const SUBSCRIBER_INIT_TIMEOUT = 5000;

/**
 * Redis 이벤트 구독 초기화
 *
 * Redis 장애로 인해 SSE 연결 요청이
 * 무기한 대기하지 않도록 최대 대기시간을 제한한다.
 *
 * 구독 초기화에 실패하더라도
 * SSE 연결 자체는 허용한다.
 */
async function initializeSubscriber(): Promise<void> {
    let timeoutTimer:
        | ReturnType<typeof setTimeout>
        | undefined;

    try {
        await Promise.race([
            initializeErpEventSubscriber(),

            new Promise<never>((_, reject) => {
                timeoutTimer = setTimeout(() => {
                    reject(
                        new Error(
                            "Redis 이벤트 구독 초기화 대기 시간 초과"
                        )
                    );
                }, SUBSCRIBER_INIT_TIMEOUT);
            }),
        ]);

    } catch (error) {
        console.warn(
            "[SSE] Redis 이벤트 구독 초기화 지연 또는 실패:",
            error
        );

    } finally {
        if (timeoutTimer !== undefined) {
            clearTimeout(timeoutTimer);
        }
    }
}

/**
 * SSE 연결 API
 *
 * GET /api/events
 *
 * - 로그인 사용자 인증
 * - Redis 이벤트 구독 초기화
 * - 사용자별 SSE 연결 등록
 * - Heartbeat 전송
 * - JWT 만료 및 연결 종료 처리
 * - 연결 종료 콜백을 통한 즉시 리소스 정리
 * - 종료된 요청의 불필요한 SSE 연결 생성 방지
 */
export async function GET(request: Request) {
    try {
        // 1. 로그인 사용자 인증
        const user = await getAuthenticatedUser();

        if (!user || user.expiresAt <= Date.now()) {
            return Response.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                }
            );
        }

        /**
         * 인증된 사용자 ID 저장
         *
         * cleanup 함수 내부에서도
         * 인증된 사용자 ID를 안전하게 사용하기 위해
         * 별도의 상수로 저장합니다.
         *
         * Non-null Assertion Operator(!)를
         * 사용하지 않고 사용자 ID를 참조합니다.
         */
        const userId = user.userId;

        /**
         * 인증 처리 중 브라우저 연결 종료 여부 확인
         *
         * 이미 요청이 종료된 경우에는
         * Redis 구독 초기화 및 SSE 연결 등록을
         * 진행하지 않습니다.
         */
        if (request.signal.aborted) {
            return new Response(null, {
                status: 204,
            });
        }

        // 2. Redis 이벤트 구독 초기화
        await initializeSubscriber();

        /**
         * Redis 구독 초기화 대기 중
         * 브라우저 연결 종료 여부 확인
         *
         * 이미 종료된 요청에 대해
         * 불필요한 SSE 연결 및 타이머가
         * 생성되는 것을 방지합니다.
         */
        if (request.signal.aborted) {
            return new Response(null, {
                status: 204,
            });
        }

        // 구독 초기화 대기 중 JWT가 만료되었는지 확인
        if (user.expiresAt <= Date.now()) {
            return Response.json(
                {
                    success: false,
                    message: "로그인이 필요합니다.",
                },
                {
                    status: 401,
                }
            );
        }

        // 3. SSE 연결 관리 변수
        let connectionId: string | null = null;

        let heartbeatTimer:
            | ReturnType<typeof setInterval>
            | null = null;

        let closed = false;

        /**
         * SSE 연결 종료 및 자원 정리
         *
         * 다음 상황에서 공통으로 호출됩니다.
         *
         * - 브라우저 연결 종료
         * - 응답 스트림 취소
         * - JWT 만료
         * - SSE 메시지 전송 실패
         * - 서버에서 강제로 연결 종료
         * - SSE 연결 등록 오류
         *
         * 여러 종료 이벤트가 동시에 발생하거나
         * 종료 콜백을 통해 다시 호출되더라도
         * 한 번만 실행되도록 처리합니다.
         */
        function cleanup(): void {
            /**
             * 중복 종료 처리 방지
             */
            if (closed) {
                return;
            }

            /**
             * 연결 종료 상태를 먼저 설정합니다.
             *
             * removeSseConnection() 내부의 종료 콜백에서
             * cleanup()이 다시 호출되더라도
             * 중복 실행되지 않도록 합니다.
             */
            closed = true;

            /**
             * Heartbeat 타이머 제거
             */
            if (heartbeatTimer !== null) {
                clearInterval(heartbeatTimer);

                heartbeatTimer = null;
            }

            /**
             * 요청 종료 이벤트 리스너 제거
             */
            request.signal.removeEventListener(
                "abort",
                cleanup
            );

            /**
             * SSE 연결 관리 객체에서 연결 제거
             *
             * 연결 ID를 먼저 초기화한 이후
             * 공통 연결 해제 함수를 호출합니다.
             *
             * 서버 측에서 이미 연결을 제거한 경우에는
             * removeSseConnection()이 별도의 작업 없이
             * 종료됩니다.
             */
            if (connectionId !== null) {
                const currentConnectionId = connectionId;

                connectionId = null;

                removeSseConnection(
                    userId,
                    currentConnectionId
                );
            }
        }

        // 4. SSE 응답 스트림 생성
        const stream = new ReadableStream<Uint8Array>(
            {
                start(controller) {
                    try {
                        /**
                         * SSE 연결 등록
                         *
                         * cleanup 함수를 종료 콜백으로
                         * 함께 전달합니다.
                         *
                         * SSE 관리 모듈에서 연결을 종료하는 경우에도
                         * Heartbeat 타이머 및 요청 종료 리스너를
                         * 즉시 정리할 수 있습니다.
                         */
                        connectionId = registerSseConnection(
                            userId,
                            user.expiresAt,
                            controller,
                            cleanup
                        );

                        // 브라우저 연결 종료 감지
                        request.signal.addEventListener(
                            "abort",
                            cleanup,
                            {
                                once: true,
                            }
                        );

                        // 이미 요청이 종료된 경우
                        if (request.signal.aborted) {
                            cleanup();

                            return;
                        }

                        // 최초 SSE 연결 완료 이벤트 전달
                        const connected =
                            sendSseEventToConnection(
                                userId,
                                connectionId,
                                {
                                    type: "connected",
                                    data: {
                                        connectedAt:
                                            new Date().toISOString(),
                                    },
                                }
                            );

                        /**
                         * 최초 연결 완료 이벤트 전송 실패 처리
                         *
                         * 전송 과정에서 연결이 종료되었을 수 있으므로
                         * Heartbeat 타이머를 생성하기 전에
                         * 연결 종료 상태를 함께 확인합니다.
                         */
                        if (!connected || closed) {
                            cleanup();

                            return;
                        }

                        /**
                         * 주기적인 Heartbeat 전송
                         *
                         * SSE 주석 메시지를 전송하여
                         * 연결이 유지되도록 처리합니다.
                         *
                         * 메시지 전송 실패 시
                         * 공통 연결 종료 처리를 수행합니다.
                         */
                        heartbeatTimer = setInterval(() => {
                            if (
                                closed ||
                                connectionId === null
                            ) {
                                cleanup();

                                return;
                            }

                            const sent = sendSseHeartbeat(
                                userId,
                                connectionId
                            );

                            // 종료되었거나 사용할 수 없는 연결
                            if (!sent) {
                                cleanup();
                            }

                        }, HEARTBEAT_INTERVAL);

                        /**
                         * Heartbeat 타이머로 인한
                         * Node.js 프로세스 종료 방해 방지
                         */
                        heartbeatTimer.unref();

                    } catch (error) {
                        cleanup();

                        console.error(
                            "[SSE] 연결 등록 오류:",
                            error
                        );

                        try {
                            controller.error(error);

                        } catch {
                            // 이미 종료된 스트림은 무시한다.
                        }
                    }
                },

                /**
                 * 응답 스트림 취소 시 연결 정리
                 */
                cancel() {
                    cleanup();
                },
            },

            /**
             * SSE 메시지 대기열 설정
             *
             * 일시적으로 여러 이벤트가 발생하더라도
             * 일정 범위까지 메시지를 대기시킨다.
             */
            {
                highWaterMark: 16,
            }
        );

        // 5. SSE 응답 반환
        return new Response(stream, {
            status: 200,

            headers: {
                "Content-Type":
                    "text/event-stream; charset=utf-8",

                "Cache-Control":
                    "no-cache, no-store, no-transform",

                "X-Accel-Buffering": "no",
            },
        });

    } catch (error) {
        console.error("[SSE] 연결 요청 오류:", error);

        return Response.json(
            {
                success: false,
                message: "실시간 연결에 실패했습니다.",
            },
            {
                status: 500,
            }
        );
    }
}