import type { ReactNode } from "react";

export interface EmptyStateProps {
    message?: ReactNode;
    actions?: ReactNode;
    className?: string;
}

/** 목록이나 패널에 표시할 조회 결과 없음 안내. */
export default function EmptyState({
    message = "조회된 데이터가 없습니다.",
    actions,
    className,
}: EmptyStateProps) {
    return (
        <div className={["empty-message", className].filter(Boolean).join(" ")}>
            <div>{message}</div>
            {actions && <div className="state-actions">{actions}</div>}
        </div>
    );
}
