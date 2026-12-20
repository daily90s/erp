"use client";

import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import LoadingState from "@/components/common/LoadingState";
import StatusBadge from "@/components/common/StatusBadge";

import type {
    LogItem,
    LogList,
} from "../types";

import {
    formatLogTimestamp,
    LOG_CATEGORY_LABELS,
    LOG_LEVEL_TONES,
    LOG_PROCESS_LABELS,
} from "../view-utils";

interface LogTableProps {
    data: LogList | null;
    selectedId: string | null;
    loading: boolean;
    error: string;
    page: number;
    canPrevious: boolean;
    canNext: boolean;
    onSelect: (id: string) => void;
    onPrevious: () => void;
    onNext: () => void;
    onRetry: () => void;
}

/**
 * 시스템 로그 목록
 *
 * - 공통 데이터 테이블 및 상태 배지 사용
 * - 기록 시각, 레벨, 로그 메시지, 모듈 및 Request ID 표시
 * - 선택한 행의 전체 정보는 별도 상세 패널에 표시
 *
 * 전체 페이지 수는 조회하지 않으므로 번호형 Pagination을
 * 사용하지 않고 공통 버튼과 페이지네이션 배치만 재사용합니다.
 */
export default function LogTable({
    data,
    selectedId,
    loading,
    error,
    page,
    canPrevious,
    canNext,
    onSelect,
    onPrevious,
    onNext,
    onRetry,
}: LogTableProps) {
    const items = data?.items ?? [];

    return (
        <section
            className="panel log-list"
            aria-label="로그 목록"
            aria-busy={loading}
        >
            <div className="panel-header">
                <h2 className="panel-title">로그 목록</h2>

                {data && (
                    <span className="panel-description">
                        현재 페이지 {items.length}건
                    </span>
                )}
            </div>

            <div className="panel-body">
                {data?.partial && (
                    <div
                        className="message-box message-warning log-partial-notice"
                        role="status"
                    >
                        일부 로그만 조회되었습니다. 조회 조건을 좁히거나
                        잠시 후 다시 조회해 주세요.
                    </div>
                )}

                {loading ? (
                    <LoadingState message="로그를 조회하고 있습니다." />
                ) : error ? (
                    <div
                        className="message-box message-error"
                        role="alert"
                    >
                        <p>{error}</p>

                        <Button
                            className="log-retry-button"
                            variant="secondary"
                            size="sm"
                            onClick={onRetry}
                        >
                            다시 조회
                        </Button>
                    </div>
                ) : items.length === 0 ? (
                    <EmptyState message="조회 조건에 해당하는 로그가 없습니다." />
                ) : (
                    <div className="table-container log-table-container">
                        <table className="data-table log-table">
                            <thead>
                                <tr>
                                    <th scope="col">시각 (KST)</th>
                                    <th scope="col">레벨</th>
                                    <th scope="col">모듈</th>
                                    <th scope="col">메시지</th>
                                    <th scope="col">Request ID</th>
                                </tr>
                            </thead>

                            <tbody>
                                {items.map(item => (
                                    <LogRow
                                        key={item.id}
                                        item={item}
                                        selected={item.id === selectedId}
                                        onSelect={onSelect}
                                    />
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                <nav
                    className="pagination log-pagination"
                    aria-label="로그 페이지 이동"
                >
                    <span
                        className="pagination-info"
                        aria-live="polite"
                    >
                        {page} 페이지
                    </span>

                    <div className="pagination-controls">
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={!canPrevious}
                            onClick={onPrevious}
                        >
                            이전
                        </Button>

                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={!canNext}
                            onClick={onNext}
                        >
                            다음
                        </Button>
                    </div>
                </nav>
            </div>
        </section>
    );
}

interface LogRowProps {
    item: LogItem;
    selected: boolean;
    onSelect: (id: string) => void;
}

/**
 * 로그 목록의 개별 기록
 *
 * 행 클릭과 키보드로 접근 가능한 메시지 버튼을 제공합니다.
 * Request ID는 목록에서 축약하고 상세 패널에서는 전체를 표시합니다.
 */
function LogRow({
    item,
    selected,
    onSelect,
}: LogRowProps) {
    const time = formatLogTimestamp(
        item.timestamp
    );

    const moduleName = item.module ?? "-";

    return (
        <tr
            className={selected ? "is-selected" : undefined}
            onClick={() => onSelect(item.id)}
        >
            <td className="log-cell-time">
                <time
                    dateTime={item.timestamp}
                    title={time}
                >
                    {time === "-" ? "-" : time.slice(11)}
                </time>
            </td>

            <td>
                <StatusBadge
                    tone={LOG_LEVEL_TONES[item.level]}
                    className={item.level === "fatal"
                        ? "log-level-fatal"
                        : undefined}
                >
                    {item.level.toUpperCase()}
                </StatusBadge>
            </td>

            <td className="log-cell-module">
                <span title={moduleName}>
                    {moduleName}
                </span>
            </td>

            <td className="log-cell-message">
                <button
                    type="button"
                    className="log-row-select"
                    aria-pressed={selected}
                    onClick={event => {
                        event.stopPropagation();

                        onSelect(item.id);
                    }}
                    title={item.message}
                >
                    {item.message}
                </button>

                <div className="log-row-source">
                    {LOG_PROCESS_LABELS[item.process]}
                    <span aria-hidden="true"> · </span>
                    {LOG_CATEGORY_LABELS[item.category]}
                </div>
            </td>

            <td className="log-cell-request">
                {item.requestId ? (
                    <span title={item.requestId}>
                        {item.requestId.slice(0, 8)}…
                    </span>
                ) : "-"}
            </td>
        </tr>
    );
}
