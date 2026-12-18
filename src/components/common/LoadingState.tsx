import type { ReactNode } from "react";

export interface LoadingStateProps {
    message?: ReactNode;
    className?: string;
}

/** 조회 중인 업무 화면에 일관된 진행 상태를 표시한다. */
export default function LoadingState({
    message = "조회 중입니다.",
    className,
}: LoadingStateProps) {
    return (
        <div
            className={["loading-message", "loading-state", className]
                .filter(Boolean).join(" ")}
            role="status"
        >
            <span className="btn-spinner" aria-hidden="true" />
            <span>{message}</span>
        </div>
    );
}
