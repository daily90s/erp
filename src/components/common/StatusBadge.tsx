import type { ComponentPropsWithoutRef } from "react";

/** 업무별 상태값을 직접 판단하지 않고 호출자가 표시 유형을 전달한다. */
export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

export interface StatusBadgeProps extends ComponentPropsWithoutRef<"span"> {
    tone?: StatusTone;
}

/** 계정, 일정, 시스템 상태 등을 같은 규격의 배지로 표시한다. */
export default function StatusBadge({
    tone = "neutral",
    className,
    children,
    ...badgeProps
}: StatusBadgeProps) {
    return (
        <span
            {...badgeProps}
            className={["status-badge", `status-badge-${tone}`, className]
                .filter(Boolean).join(" ")}
        >
            {children}
        </span>
    );
}
