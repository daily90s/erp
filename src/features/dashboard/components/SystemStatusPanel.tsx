"use client";

import { useEffect, useState } from "react";
import { Database, Radio, Server } from "lucide-react";

import {
    useEvent,
    type EventConnectionStatus,
} from "@/components/providers/EventProvider";
import { useWorkspaceTabActive } from "@/features/workspace/hooks/useWorkspaceTabActive";

import { getSystemStatusApi } from "@/features/system-status/api";
import type { SystemStatus } from "@/features/system-status/types";

import "../system-status.css";

/**
 * 서버 상태 재조회 대기 시간 (30초)
 * 이전 조회 종료 시점부터 계산하여 동시 요청을 방지한다.
 */
const REFRESH_INTERVAL = 30000;
/**
 * 브라우저 API 요청 제한 시간 (8초)
 * 서버 인증 및 연결 점검 응답이 지연될 때 화면의 조회를 종료한다.
 */
const REQUEST_TIMEOUT = 8000;

/**
 * 최근 점검 시각 표시 형식 (한국 표준시)
 */
const TIME_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
});

/**
 * 상태 표시 색상 구분
 * normal: 정상 / warning: 주의 / error: 연결 실패 / unknown: 확인 불가 또는 확인 중
 */
type StatusTone = "normal" | "warning" | "error" | "unknown";

/**
 * 각 서비스의 화면 표시 정보
 */
interface StatusDisplay {
    // 사용자에게 표시할 상태 문구
    label: string;
    // CSS 상태 색상 구분
    tone: StatusTone;
}

/**
 * 가장 최근 서버 상태 조회 결과
 */
interface StatusResult {
    // 성공 시 서버 응답 데이터, 실패 시 null
    data: SystemStatus | null;
    // 시스템 상태 조회 API 자체의 실패 여부
    failed: boolean;
}

/**
 * API를 통해 상태를 확인할 수 없는 경우
 * 개별 서비스가 중단된 것으로 단정하지 않는다.
 */
const UNKNOWN_STATUS: StatusDisplay = {
    label: "조회 불가",
    tone: "unknown",
};

/**
 * 최초 서버 상태 조회 결과가 아직 없는 경우
 */
const CHECKING_STATUS: StatusDisplay = {
    label: "확인 중",
    tone: "unknown",
};

/**
 * 기존 EventProvider의 연결 상태별 화면 표시 정보
 * SSE에 별도 연결하거나 상태 조회 API를 호출하지 않는다.
 */
const SSE_STATUS: Record<EventConnectionStatus, StatusDisplay> = {
    CONNECTED: { label: "정상", tone: "normal" },
    CONNECTING: { label: "연결 중", tone: "warning" },
    RECONNECTING: { label: "재연결 중", tone: "warning" },
    DISCONNECTED: { label: "연결 끊김", tone: "error" },
};

/**
 * 관리자 전용 시스템 상태 패널
 *
 * - 활성 홈 탭, 표시 중인 브라우저에서만 서버 상태 조회
 * - 요청 완료 후 다음 조회 예약으로 중복 요청 방지
 * - SSE는 기존 EventProvider의 연결 상태만 사용
 */
export default function SystemStatusPanel() {
    // 현재 워크스페이스에서 홈 탭이 활성 상태인지 확인한다.
    const isActive = useWorkspaceTabActive();
    // 공통 EventProvider에서 현재 브라우저의 실시간 연결 상태를 읽는다.
    const { connectionStatus } = useEvent();

    // 마지막 서버 상태 조회 결과를 저장한다. null은 최초 점검 전 상태이다.
    const [result, setResult] = useState<StatusResult | null>(null);

    /**
     * 홈 활성화 여부에 연동된 서버 상태 자동 조회
     * 사용자 정보 객체 또는 SSE 연결 상태가 변경되어도 타이머를 불필요하게 재생성하지 않는다.
     */
    useEffect(() => {
        // 다른 업무 탭에서는 새로운 상태 조회를 실행하지 않는다.
        if (!isActive) {
            return;
        }

        // Effect 정리 이후 비동기 응답에 의한 상태 변경을 차단한다.
        let disposed = false;
        // 다음 서버 상태 조회 예약 타이머
        let timer: number | undefined;
        // 현재 진행 중인 API 요청의 취소 및 중복 실행 방지 참조
        let request: AbortController | undefined;

        /**
         * 다음 조회 예약 취소 및 타이머 참조 초기화
         */
        function clearTimer() {
            if (timer !== undefined) {
                window.clearTimeout(timer);
                timer = undefined;
            }
        }

        /**
         * 서버 상태 조회 및 후속 조회 예약
         * API 요청을 순차 처리하여 한 번에 하나의 요청만 진행한다.
         */
        async function refresh() {
            clearTimer();

            // 종료된 Effect, 숨겨진 브라우저 탭, 이미 조회 중인 경우는 실행하지 않는다.
            if (disposed || document.hidden || request) {
                return;
            }

            // 현재 요청 전용 취소 컨트롤러 생성
            const controller = new AbortController();
            request = controller;

            // 응답 제한 시간 초과 시 브라우저의 API 요청을 취소한다.
            const timeout = window.setTimeout(
                () => controller.abort(),
                REQUEST_TIMEOUT,
            );

            try {
                const data = await getSystemStatusApi(controller.signal);

                // 화면이 유지되고 요청이 취소되지 않은 경우에만 조회 결과를 반영한다.
                if (!disposed && !controller.signal.aborted) {
                    setResult({ data, failed: false });
                }
            } catch {
                // 화면이 표시 중인 경우에는 통신 실패를 조회 불가 상태로 표시한다.
                if (!disposed && !document.hidden) {
                    setResult({ data: null, failed: true });
                }
            } finally {
                // 요청 제한 타이머와 진행 중인 요청 참조를 정리한다.
                window.clearTimeout(timeout);
                request = undefined;

                // 요청 종료 후 30초 뒤에 다음 조회를 예약한다.
                if (!disposed && !document.hidden) {
                    timer = window.setTimeout(
                        () => void refresh(),
                        REFRESH_INTERVAL,
                    );
                }
            }
        }

        /**
         * 브라우저 탭 표시 상태 변경 처리
         * 숨김 상태에서는 조회를 중단하고 다시 표시될 때 조회를 재개한다.
         */
        function handleVisibilityChange() {
            // 다른 브라우저 탭으로 이동하거나 창이 숨겨지면 예약과 진행 중인 요청을 취소한다.
            if (document.hidden) {
                clearTimer();
                request?.abort();
                return;
            }

            void refresh();
        }

        // 활성 홈 탭 진입 시 최초 상태 조회
        void refresh();

        // 브라우저 탭의 표시 상태 변경 이벤트 구독
        document.addEventListener(
            "visibilitychange",
            handleVisibilityChange,
        );

        // 홈 탭 비활성화 또는 패널 제거 시 타이머, 요청, 이벤트 리스너를 정리한다.
        return () => {
            disposed = true;
            clearTimer();
            request?.abort();

            document.removeEventListener(
                "visibilitychange",
                handleVisibilityChange,
            );
        };
    }, [isActive]);

    // 최근 서버 응답이 없을 때는 점검 중 또는 조회 불가로 구분한다.
    const data = result?.data;
    const fallback = result?.failed
        ? UNKNOWN_STATUS
        : CHECKING_STATUS;

    /**
     * MySQL 표시 상태
     * 서버의 실제 쿼리 성공 여부를 기준으로 결정한다.
     */
    const database: StatusDisplay = !data
        ? fallback
        : data.database === "AVAILABLE"
            ? { label: "정상", tone: "normal" }
            : { label: "응답 없음", tone: "error" };

    /**
     * Redis 표시 상태
     * PING 응답과 별도 Pub/Sub 구독 클라이언트 상태를 모두 확인한다.
     */
    const redis: StatusDisplay = !data
        ? fallback
        : data.redis !== "AVAILABLE"
            ? { label: "응답 없음", tone: "error" }
            : !data.redisSubscriberReady
                ? { label: "구독 미연결", tone: "warning" }
                : { label: "정상", tone: "normal" };

    // SSE 연결이 유지되더라도 Redis 구독 장애 중에는
    // 실시간 업무 이벤트가 전달되지 않을 수 있다.
    const sse: StatusDisplay =
        connectionStatus === "CONNECTED" &&
        data &&
        (
            data.redis !== "AVAILABLE" ||
            !data.redisSubscriberReady
        )
            ? { label: "연결됨 · 전달 제한", tone: "warning" }
            : SSE_STATUS[connectionStatus];

    // 서비스별 명칭, 아이콘, 화면 표시 상태 구성
    const items = [
        { name: "MySQL", icon: Database, status: database },
        { name: "Redis", icon: Server, status: redis },
        { name: "SSE", icon: Radio, status: sse },
    ];

    return (
        <section className="system-status-panel">
            {/* 시스템 상태 제목 및 서버 점검 시각 */}
            <header className="system-status-header">
                <h2>시스템 상태</h2>

                {/* 서버 응답이 있는 경우 최근 점검 완료 시각 표시 */}
                {data && (
                    <span className="system-status-checked-at">
                        최근 확인 {TIME_FORMATTER.format(new Date(data.checkedAt))}
                    </span>
                )}
            </header>

            {/* MySQL, Redis, SSE 상태 목록 */}
            <div className="system-status-grid">
                {items.map(({ name, icon: Icon, status }) => (
                    <div
                        className="system-status-item"
                        key={name}
                    >
                        {/* 서비스 아이콘 및 명칭 */}
                        <div className="system-status-name">
                            <Icon size={18} aria-hidden="true" />
                            <span>{name}</span>
                        </div>

                        {/* 상태별 색상 및 문구 (색상만으로 상태를 구분하지 않는다.) */}
                        <div
                            className={
                                "system-status-value system-status-" + status.tone
                            }
                        >
                            <span
                                className="system-status-dot"
                                aria-hidden="true"
                            />
                            {status.label}
                        </div>
                    </div>
                ))}
            </div>
        </section>
    );
}
