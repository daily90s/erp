import type { ReactNode } from "react";

export interface PageHeaderProps {
    title: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    className?: string;
}

/** 관리 화면 제목 및 작업 버튼을 공통 구조로 정렬한다. */
export default function PageHeader({
    title,
    description,
    actions,
    className,
}: PageHeaderProps) {
    return (
        <header className={["page-header", className].filter(Boolean).join(" ")}>
            <div>
                <h1 className="page-title">{title}</h1>
                {description && <p className="page-description">{description}</p>}
            </div>
            {actions && <div className="page-actions">{actions}</div>}
        </header>
    );
}
