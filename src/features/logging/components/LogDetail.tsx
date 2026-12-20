"use client";

import {
    useState,
    type ReactNode,
} from "react";

import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import StatusBadge from "@/components/common/StatusBadge";

import type {
    LogItem,
} from "../types";

import {
    formatLogTimestamp,
    LOG_CATEGORY_LABELS,
    LOG_LEVEL_TONES,
    LOG_PROCESS_LABELS,
    tokenizeSqlDisplay,
} from "../view-utils";

interface LogDetailProps {
    item: LogItem | null;
    onSearchRequest: (item: LogItem) => void;
}

/** 로그 상세의 복사 및 표시 상태 */
type SqlView = "bound" | "template";

/**
 * 로그 상세 정보
 *
 * 서버가 허용한 기록만 표시하며 원본 파일 및
 * 미마스킹 SQL을 별도로 가져오는 기능은 제공하지 않습니다.
 */
export default function LogDetail({
    item,
    onSearchRequest,
}: LogDetailProps) {
    if (!item) {
        return (
            <section
                className="panel log-detail"
                aria-label="로그 상세"
            >
                <div className="panel-header">
                    <h2 className="panel-title">로그 상세</h2>
                </div>

                <div className="panel-body">
                    <EmptyState message="목록에서 로그를 선택해 주세요." />
                </div>
            </section>
        );
    }

    // 기록 변경 시 SQL 표시 유형과 복사 메시지도 초기화합니다.
    return (
        <SelectedLogDetail
            key={item.id}
            item={item}
            onSearchRequest={onSearchRequest}
        />
    );
}

/** 선택된 기록에 대한 메타데이터 및 상세 내용 */
function SelectedLogDetail({
    item,
    onSearchRequest,
}: {
    item: LogItem;
    onSearchRequest: (item: LogItem) => void;
}) {
    const [sqlView, setSqlView] = useState<SqlView>("bound");

    const [copyFeedback, setCopyFeedback] = useState("");

    const sql = sqlView === "template"
        ? item.sqlTemplate
        : item.sql ?? item.sqlTemplate;

    /** 클립보드에 서버가 반환한 표시용 값만 복사합니다. */
    async function copy(
        text: string,
        label: string
    ): Promise<void> {
        try {
            await navigator.clipboard.writeText(text);

            setCopyFeedback(label + " 복사 완료");
        } catch {
            setCopyFeedback(
                "복사에 실패했습니다. 텍스트를 직접 선택해 주세요."
            );
        }
    }

    const meta: { label: string; value: ReactNode }[] = [
        {
            label: "발생 시각",
            value: formatLogTimestamp(item.timestamp),
        },
        {
            label: "실행 환경",
            value: LOG_PROCESS_LABELS[item.process],
        },
        {
            label: "로그 분류",
            value: LOG_CATEGORY_LABELS[item.category],
        },
        {
            label: "모듈",
            value: item.module ?? "-",
        },
    ];

    if (item.operation !== undefined) {
        meta.push({
            label: "실행 작업",
            value: item.operation,
        });
    }

    if (item.model !== undefined) {
        meta.push({
            label: "모델",
            value: item.model,
        });
    }

    if (item.method || item.route) {
        meta.push({
            label: "API",
            value: [item.method, item.route].filter(Boolean).join(" "),
        });
    }

    if (item.status !== undefined) {
        meta.push({
            label: "HTTP 상태",
            value: item.status,
        });
    }

    if (item.durationMs !== undefined) {
        meta.push({
            label: "실행 시간",
            value: item.durationMs.toLocaleString("ko-KR") + " ms",
        });
    }

    if (item.userId !== undefined) {
        meta.push({
            label: "사용자 ID",
            value: item.userId,
        });
    }

    if (item.errorType !== undefined) {
        meta.push({
            label: "오류 유형",
            value: item.errorType,
        });
    }

    if (item.notificationJobId !== undefined) {
        meta.push({
            label: "예약 작업 ID",
            value: item.notificationJobId,
        });
    }

    if (item.scheduleId !== undefined) {
        meta.push({
            label: "일정 ID",
            value: item.scheduleId,
        });
    }

    const countFields = [
        ["전체 메뉴", item.totalMenuCount],
        ["활성 메뉴", item.activeMenuCount],
        ["비활성 메뉴", item.inactiveMenuCount],
        ["전체 상세 권한", item.totalPermissionCount],
        ["활성 상세 권한", item.activePermissionCount],
        ["비활성 상세 권한", item.inactivePermissionCount],
        ["조회 대상", item.selected],
        ["선점", item.claimed],
        ["발송", item.sent],
        ["취소", item.cancelled],
        ["건너뜀", item.skipped],
        ["실패", item.errors],
        ["처리", item.processed],
        ["다음 조회 위치", item.nextCursor],
        ["조회 주기 (ms)", item.pollIntervalMs],
    ] as const;

    for (const [label, value] of countFields) {
        if (value !== undefined) {
            meta.push({ label, value });
        }
    }

    return (
        <section
            className="panel log-detail"
            aria-label="로그 상세"
        >
            <div className="panel-header">
                <h2 className="panel-title">로그 상세</h2>

                <StatusBadge
                    tone={LOG_LEVEL_TONES[item.level]}
                    className={item.level === "fatal"
                        ? "log-level-fatal"
                        : undefined}
                >
                    {item.level.toUpperCase()}
                </StatusBadge>
            </div>

            <div className="panel-body log-detail-content">
                <p className="log-detail-message">
                    {item.message}
                </p>

                <dl className="log-detail-meta">
                    {meta.map(field => (
                        <div
                            key={field.label}
                            className="log-meta-row"
                        >
                            <dt>{field.label}</dt>
                            <dd>{field.value}</dd>
                        </div>
                    ))}
                </dl>

                <section className="log-detail-section">
                    <h3>Request ID</h3>

                    {item.requestId ? (
                        <>
                            <div className="log-detail-request">
                                {item.requestId}
                            </div>

                            <div className="log-detail-actions">
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                        void copy(
                                            item.requestId ?? "",
                                            "Request ID"
                                        );
                                    }}
                                >
                                    복사
                                </Button>

                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => onSearchRequest(item)}
                                >
                                    관련 로그 조회
                                </Button>
                            </div>
                        </>
                    ) : (
                        <p className="panel-description">
                            연결된 요청 ID가 없습니다.
                        </p>
                    )}
                </section>

                {item.category === "sql" && (
                    <section className="log-detail-section">
                        <div className="log-detail-section-header">
                            <h3>실행 SQL</h3>

                            {sql && (
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                        void copy(sql, "SQL");
                                    }}
                                >
                                    복사
                                </Button>
                            )}
                        </div>

                        {item.sqlTemplate && (
                            <div
                                className="log-detail-actions"
                                aria-label="SQL 표시 유형"
                            >
                                <Button
                                    size="sm"
                                    variant={sqlView === "bound"
                                        ? "primary"
                                        : "secondary"}
                                    aria-pressed={sqlView === "bound"}
                                    onClick={() => setSqlView("bound")}
                                >
                                    조회용 SQL
                                </Button>

                                <Button
                                    size="sm"
                                    variant={sqlView === "template"
                                        ? "primary"
                                        : "secondary"}
                                    aria-pressed={sqlView === "template"}
                                    onClick={() => setSqlView("template")}
                                >
                                    템플릿
                                </Button>
                            </div>
                        )}

                        {sql ? (
                            <>
                                <pre className="log-code">
                                    <code>
                                        {tokenizeSqlDisplay(sql).map(
                                            (token, index) => (
                                                <span
                                                    key={index}
                                                    className={"log-sql-" + token.kind}
                                                >
                                                    {token.text}
                                                </span>
                                            )
                                        )}
                                    </code>
                                </pre>

                                <p className="panel-description">
                                    조회용 SQL이며 민감정보는 마스킹됩니다.
                                </p>
                            </>
                        ) : (
                            <p className="panel-description">
                                표시 가능한 SQL 원문이 없습니다.
                            </p>
                        )}

                        <h3>파라미터</h3>

                        {item.parameters === undefined ? (
                            <p className="panel-description">
                                기록된 파라미터가 없습니다.
                            </p>
                        ) : (
                            <pre className="log-code log-parameters">
                                {JSON.stringify(item.parameters, null, 4)}
                            </pre>
                        )}
                    </section>
                )}

                {Boolean(item.stackFrames?.length) && (
                    <section className="log-detail-section">
                        <div className="log-detail-section-header">
                            <h3>스택 추적</h3>

                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                    void copy(
                                        item.stackFrames?.join("\n") ?? "",
                                        "스택 추적"
                                    );
                                }}
                            >
                                복사
                            </Button>
                        </div>

                        <pre className="log-code log-stack">
                            {item.stackFrames?.join("\n")}
                        </pre>
                    </section>
                )}

                {copyFeedback && (
                    <p
                        className="panel-description"
                        role="status"
                    >
                        {copyFeedback}
                    </p>
                )}
            </div>
        </section>
    );
}
