"use client";

/** 번호형 및 현재 페이지/전체 페이지 표시를 모두 지원한다. */
export interface PaginationProps {
    currentPage: number;
    totalPages: number;
    totalCount?: number;
    onPageChange: (page: number) => void;
    mode?: "numbers" | "summary";
    disabled?: boolean;
    className?: string;
    countLabel?: string;
}

/** 첫 페이지, 마지막 페이지와 현재 페이지 주변 번호를 표시한다. */
function getPageItems(current: number, total: number): (number | string)[] {
    if (total <= 7) {
        return Array.from({ length: total }, (_, index) => index + 1);
    }

    const start = Math.max(2, Math.min(current - 1, total - 4));
    const end = Math.min(total - 1, Math.max(current + 1, 5));
    const pages: (number | string)[] = [1];

    if (start > 2) pages.push("start-ellipsis");
    for (let page = start; page <= end; page++) pages.push(page);
    if (end < total - 1) pages.push("end-ellipsis");
    pages.push(total);

    return pages;
}

/** 페이지 계산과 데이터 조회는 부모 화면에서 수행하고 이동 요청만 전달한다. */
export default function Pagination({
    currentPage,
    totalPages,
    totalCount,
    onPageChange,
    mode = "numbers",
    disabled = false,
    className,
    countLabel = "전체",
}: PaginationProps) {
    const total = Number.isSafeInteger(totalPages) && totalPages > 0 ? totalPages : 0;
    const current = total
        ? Math.min(total, Math.max(1, Number.isSafeInteger(currentPage) ? currentPage : 1))
        : 0;

    function changePage(page: number) {
        if (!disabled && page >= 1 && page <= total && page !== current) {
            onPageChange(page);
        }
    }

    return (
        <nav
            className={["pagination", className].filter(Boolean).join(" ")}
            aria-label="페이지 이동"
        >
            {totalCount !== undefined && (
                <span className="pagination-info">{countLabel} {totalCount}건</span>
            )}
            <div className="pagination-controls">
                <button
                    type="button"
                    className="pagination-button"
                    disabled={disabled || current <= 1}
                    onClick={() => changePage(current - 1)}
                >
                    이전
                </button>

                {mode === "summary" ? (
                    <span className="pagination-summary" aria-live="polite">
                        {current} / {total}
                    </span>
                ) : getPageItems(current, total).map((item) =>
                    typeof item === "number" ? (
                        <button
                            key={item}
                            type="button"
                            className={["pagination-button", item === current
                                ? "pagination-button-active" : ""].filter(Boolean).join(" ")}
                            aria-current={item === current ? "page" : undefined}
                            aria-label={`${item}페이지`}
                            disabled={disabled}
                            onClick={() => changePage(item)}
                        >
                            {item}
                        </button>
                    ) : (
                        <span key={item} className="pagination-ellipsis" aria-hidden="true">…</span>
                    )
                )}

                <button
                    type="button"
                    className="pagination-button"
                    disabled={disabled || total === 0 || current >= total}
                    onClick={() => changePage(current + 1)}
                >
                    다음
                </button>
            </div>
        </nav>
    );
}
