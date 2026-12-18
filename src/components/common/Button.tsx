import type { ComponentPropsWithRef, ReactNode } from "react";

/** 공통 버튼 디자인 유형 */
export type ButtonVariant =
    | "primary"
    | "secondary"
    | "search"
    | "edit"
    | "danger"
    | "danger-solid"
    | "icon";

/** 공통 버튼 크기 */
export type ButtonSize = "sm" | "md" | "lg";

/** 기본 HTML 버튼 속성과 ref를 그대로 지원한다. */
export interface ButtonProps extends ComponentPropsWithRef<"button"> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    loading?: boolean;
    loadingText?: ReactNode;
}

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
    primary: "btn-primary",
    secondary: "btn-secondary",
    search: "btn-search",
    edit: "btn-edit",
    danger: "btn-danger",
    "danger-solid": "btn-danger-solid",
    icon: "btn-icon",
};

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
    sm: "btn-sm",
    md: "btn-md",
    lg: "btn-lg",
};

/** 버튼 디자인과 처리 상태를 통일한다. 실제 업무 처리는 호출자가 담당한다. */
export default function Button({
    variant = "primary",
    size,
    loading = false,
    loadingText,
    disabled = false,
    type = "button",
    className,
    children,
    ...buttonProps
}: ButtonProps) {
    const buttonClassName = [
        BUTTON_VARIANT_CLASSES[variant],
        size ? BUTTON_SIZE_CLASSES[size] : undefined,
        className,
    ].filter(Boolean).join(" ");

    return (
        <button
            {...buttonProps}
            type={type}
            className={buttonClassName}
            disabled={disabled || loading}
            aria-busy={loading ? true : buttonProps["aria-busy"]}
        >
            {/* 처리 중에는 중복 클릭을 막고 로딩 상태를 표시한다. */}
            {loading && <span className="btn-spinner" aria-hidden="true" />}
            {loading && loadingText !== undefined ? loadingText : children}
        </button>
    );
}
