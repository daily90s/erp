import { getAuthenticatedUser } from "@/lib/auth/api-auth";
import { initializeErpEventSubscriber } from "@/lib/events/event-bus";
import { prisma } from "@/lib/database/prisma";
import {
    registerSseConnection,
    removeSseConnection,
    sendSseEventToConnection,
    sendSseHeartbeat,
} from "@/lib/events/sse";

import { getRequestContext, runWithoutRequestContext } from "@/lib/logging/request-context";
import { withRequestLogging } from "@/lib/logging/request-logger";
import { logger } from "@/lib/logging/logger";
import { logInfrastructure } from "@/lib/logging/infrastructure-logger";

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
 *
 * Heartbeat 전송 이전에
 * 현재 사용자 인증 상태를 함께 확인합니다.
 */
const HEARTBEAT_INTERVAL = 30000;

/**
 * Redis 이벤트 구독 초기화 최대 대기시간 (5초)
 */
const SUBSCRIBER_INIT_TIMEOUT = 5000;

/**
 * SSE 연결 사용자 인증 상태 확인
 *
 * 최초 SSE 연결 요청에서 JWT 검증이 완료되었으므로
 * 이후에는 연결 당시의 인증 정보를 기준으로
 * DB의 현재 사용자 인증 상태를 확인합니다.
 *
 * - JWT 만료 여부 확인
 * - 사용자 존재 여부 확인
 * - 사용자 활성 상태 확인
 * - 인증 버전 일치 여부 확인
 *
 * Redis 인증 무효화 이벤트가 누락되더라도
 * DB 기준으로 기존 연결의 유효성을 확인합니다.
 *
 * DB 조회 오류는 호출부에서 별도로 처리합니다.
 */
async function isSseAuthenticationValid(
    userId: number,
    authVersion: number,
    expiresAt: number
): Promise<boolean> {

    // JWT 만료 여부 확인
    if (expiresAt <= Date.now()) {
        return false;
    }

    /**
     * 현재 사용자 인증 상태 조회
     *
     * SSE 연결 유지 여부를 판단하는 데 필요한
     * 최소한의 컬럼만 조회합니다.
     */
    const user = await prisma.users.findUnique({
        where: {
            user_id: userId,
        },
        select: {
            is_active: true,
            auth_version: true,
        },
    });

    // 사용자가 존재하지 않거나 비활성화된 경우
    if (!user || !user.is_active) {
        return false;
    }

    // 연결 당시 인증 버전과 현재 DB 인증 버전 비교
    if (user.auth_version !== authVersion) {
        return false;
    }

    /**
     * DB 조회 중 JWT 만료 여부 재확인
     */
    return expiresAt > Date.now();
}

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
            runWithoutRequestContext(initializeErpEventSubscriber),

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
        logInfrastructure(
            "sse.subscriptionDelayed",
            "warn",
            "SSE Redis 이벤트 구독 초기화 지연 또는 실패",
            { module: "SSE" },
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
 * - SSE 연결 등록 전후 인증 상태 재확인
 * - 사용자별 SSE 연결 및 인증 버전 등록
 * - Heartbeat 전송 및 주기적인 인증 상태 확인
 * - JWT 만료 및 인증 무효화 처리
 * - 연결 종료 콜백을 통한 즉시 리소스 정리
 * - 종료된 요청의 불필요한 SSE 연결 생성 방지
 */
async function handleGET(request: Request) {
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
         * 인증된 사용자 정보 저장
         *
         * cleanup 및 인증 상태 확인 함수 내부에서도
         * 인증된 사용자 정보를 안전하게 사용하기 위해
         * 별도의 상수로 저장합니다.
         *
         * Non-null Assertion Operator(!)를
         * 사용하지 않고 인증 정보를 참조합니다.
         */
        const userId = user.userId;
        const authVersion = user.authVersion;
        const expiresAt = user.expiresAt;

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

        /**
         * SSE 연결 등록 이전 인증 상태 재확인
         *
         * Redis 구독 초기화 대기 중
         * 비밀번호 변경, 계정 비활성화 또는
         * JWT 만료가 발생했을 가능성을 확인합니다.
         */
        const authenticationValid =
            await isSseAuthenticationValid(
                userId,
                authVersion,
                expiresAt
            );

        /**
         * 인증 상태 재확인 중
         * 브라우저 연결 종료 여부 확인
         */
        if (request.signal.aborted) {
            return new Response(null, {
                status: 204,
            });
        }

        // 인증 상태가 유효하지 않은 경우
        if (!authenticationValid) {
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
        // 종료 콜백은 다른 요청이나 Redis 이벤트에서도 호출될 수 있습니다.
        // 최초 연결의 추적 정보만 별도로 보존합니다.
        const connectionContext = getRequestContext();
        const connectionStartedAt = Date.now();
        let connectionId: string | null = null;

        let heartbeatTimer:
            | ReturnType<typeof setInterval>
            | null = null;

        let closed = false;

        /**
         * 인증 상태 확인 진행 여부
         *
         * 이전 Heartbeat의 DB 조회가 완료되지 않은
         * 상태에서 다음 Heartbeat가 실행되더라도
         * 동일한 연결의 인증 확인 작업이
         * 중복 실행되지 않도록 관리합니다.
         */
        let authenticationChecking = false;

        /**
         * SSE 연결 종료 및 자원 정리
         *
         * 다음 상황에서 공통으로 호출됩니다.
         *
         * - 브라우저 연결 종료
         * - 응답 스트림 취소
         * - JWT 만료
         * - 인증 무효화
         * - 인증 상태 확인 오류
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

                /**
                 * SSE 연결 종료 및 전체 연결 유지 시간 기록
                 *
                 * 최초 연결의 요청 문맥을 사용하여
                 * 다른 요청의 추적 정보가 섞이지 않도록 합니다.
                 */
                runWithoutRequestContext(() => {
                    logger.info("SSE 연결 종료", {
                        ...connectionContext,
                        module: "SSE",
                        operation: "disconnect",
                        durationMs: Math.max(
                            0,
                            Date.now() - connectionStartedAt
                        ),
                    });
                });

                removeSseConnection(
                    userId,
                    currentConnectionId
                );
            }
        }

        /**
         * SSE 연결 인증 상태 확인 및 Heartbeat 전송
         *
         * Redis 인증 무효화 이벤트가 누락된 경우에도
         * 주기적으로 DB 인증 상태를 확인하여
         * 유효하지 않은 연결을 종료합니다.
         *
         * 인증 상태 확인에 성공한 경우에만
         * Heartbeat 메시지를 전송합니다.
         */
        async function checkAuthenticationAndHeartbeat():
            Promise<void> {

            /**
             * 연결 종료 여부 확인
             */
            if (
                closed ||
                connectionId === null ||
                request.signal.aborted
            ) {
                cleanup();

                return;
            }

            /**
             * 인증 상태 확인 작업 중복 실행 방지
             */
            if (authenticationChecking) {
                return;
            }

            authenticationChecking = true;

            /**
             * 현재 연결 ID 저장
             *
             * 비동기 DB 조회 이후에도
             * 동일한 연결인지 확인하기 위해 사용합니다.
             */
            const currentConnectionId = connectionId;

            try {
                /**
                 * 현재 사용자 인증 상태 확인
                 */
                const valid =
                    await isSseAuthenticationValid(
                        userId,
                        authVersion,
                        expiresAt
                    );

                /**
                 * 비동기 인증 상태 확인 중
                 * 연결이 종료되었는지 재확인
                 *
                 * Redis 인증 무효화 이벤트 또는
                 * 브라우저 연결 종료가 발생한 경우
                 * 추가 메시지를 전송하지 않습니다.
                 */
                if (
                    closed ||
                    connectionId !== currentConnectionId ||
                    request.signal.aborted
                ) {
                    cleanup();

                    return;
                }

                /**
                 * 인증 상태가 유효하지 않은 경우
                 *
                 * 이미 시작된 SSE 응답의 HTTP 상태를
                 * 401로 변경할 수 없으므로
                 * 기존 연결을 종료합니다.
                 *
                 * 브라우저는 SSE 재연결 및
                 * 현재 사용자 정보 조회 과정에서
                 * HTTP 401 응답을 확인하게 됩니다.
                 */
                if (!valid) {
                    cleanup();

                    return;
                }

                /**
                 * 인증 상태가 유효한 연결에
                 * Heartbeat 메시지 전송
                 */
                const sent = sendSseHeartbeat(
                    userId,
                    currentConnectionId
                );

                // 종료되었거나 사용할 수 없는 연결
                if (!sent) {
                    cleanup();
                }

            } catch (error) {
                /**
                 * 인증 상태 확인 중 DB 조회 오류 발생
                 *
                 * 인증 상태를 확인할 수 없는 연결을
                 * 계속 유지하지 않고 종료합니다.
                 *
                 * DB 조회 오류를 인증 실패로 단정하지 않으며,
                 * 브라우저의 기존 재연결 정책을 통해
                 * 인증 상태를 다시 확인합니다.
                 */
                if (!closed) {
                    logger.error("[SSE] 연결 인증 상태 확인 오류", error, { module: "EVENTS" });
                }

                cleanup();

            } finally {
                /**
                 * 인증 상태 확인 작업 종료
                 */
                authenticationChecking = false;
            }
        }

        // 4. SSE 응답 스트림 생성
        const stream = new ReadableStream<Uint8Array>(
            {
                async start(controller) {
                    try {
                        /**
                         * SSE 연결 등록
                         *
                         * 연결 당시 인증 버전과
                         * cleanup 함수를 함께 등록합니다.
                         *
                         * SSE 관리 모듈에서 연결을 종료하는 경우에도
                         * Heartbeat 타이머 및 요청 종료 리스너를
                         * 즉시 정리할 수 있습니다.
                         */
                        connectionId = registerSseConnection(
                            userId,
                            authVersion,
                            expiresAt,
                            controller,
                            cleanup
                        );

                        runWithoutRequestContext(() => {
                            logger.info("SSE 연결 등록", {
                                ...connectionContext,
                                module: "SSE",
                                operation: "connect",
                            });
                        });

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

                        /**
                         * SSE 연결 등록 직후 인증 상태 재확인
                         *
                         * 연결 등록 이전의 DB 조회와
                         * 실제 SSE 연결 등록 사이에
                         * 인증 무효화가 발생할 수 있습니다.
                         *
                         * 연결 등록 직후 DB 인증 상태를
                         * 다시 확인하여 해당 시간 차이로 인한
                         * 인증 무효화 이벤트 누락을 보완합니다.
                         */
                        const registeredConnectionId =
                            connectionId;

                        const valid =
                            await isSseAuthenticationValid(
                                userId,
                                authVersion,
                                expiresAt
                            );

                        /**
                         * 인증 상태 확인 중
                         * 연결 종료 여부 재확인
                         */
                        if (
                            closed ||
                            connectionId !== registeredConnectionId ||
                            request.signal.aborted
                        ) {
                            cleanup();

                            return;
                        }

                        /**
                         * 연결 등록 이후 인증 상태가
                         * 유효하지 않은 경우 연결 종료
                         */
                        if (!valid) {
                            cleanup();

                            return;
                        }

                        // 최초 SSE 연결 완료 이벤트 전달
                        const connected =
                            sendSseEventToConnection(
                                userId,
                                registeredConnectionId,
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
                         * 주기적인 인증 상태 확인 및
                         * Heartbeat 전송
                         *
                         * 별도의 인증 상태 확인 타이머를
                         * 생성하지 않고 기존 Heartbeat
                         * 타이머를 함께 사용합니다.
                         *
                         * 인증 상태 확인 함수 내부에서
                         * 비동기 DB 조회 오류 및
                         * 중복 실행을 처리합니다.
                         */
                        heartbeatTimer = setInterval(() => {
                            void checkAuthenticationAndHeartbeat();

                        }, HEARTBEAT_INTERVAL);

                        /**
                         * Heartbeat 타이머로 인한
                         * Node.js 프로세스 종료 방해 방지
                         */
                        heartbeatTimer.unref();

                    } catch (error) {
                        cleanup();

                        logger.error("[SSE] 연결 등록 오류", error, { module: "EVENTS" });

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
        logger.error("[SSE] 연결 요청 오류", error, { module: "EVENTS" });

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

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/events",
    handleGET
);
