import type { ReactNode } from "react";

/** 호출자가 입력창에 전달할 접근성 및 필수 입력 속성 */
export interface FormControlProps {
    id: string;
    required: boolean;
    "aria-invalid"?: true;
    "aria-describedby"?: string;
}

export interface FormFieldProps {
    id: string;
    label: ReactNode;
    required?: boolean;
    description?: string;
    error?: string;
    className?: string;
    children: ReactNode | ((controlProps: FormControlProps) => ReactNode);
}

/**
 * 입력 항목의 제목, 필수 표시, 설명 및 오류 메시지를 일관되게 구성한다.
 * render 함수로 입력창을 전달하면 id와 오류 메시지 연결도 함께 제공한다.
 */
export default function FormField({
    id,
    label,
    required = false,
    description,
    error,
    className,
    children,
}: FormFieldProps) {
    const descriptionId = `${id}-description`;
    const errorId = `${id}-error`;
    const describedBy = [
        description ? descriptionId : undefined,
        error ? errorId : undefined,
    ].filter(Boolean).join(" ") || undefined;

    const controlProps: FormControlProps = {
        id,
        required,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy,
    };

    return (
        <div className={["form-field", className].filter(Boolean).join(" ")}>
            <label htmlFor={id} className="form-label">
                {label}
                {required && (
                    <span className="form-required" aria-hidden="true"> *</span>
                )}
            </label>

            {typeof children === "function" ? children(controlProps) : children}

            {description && (
                <p id={descriptionId} className="form-help">{description}</p>
            )}
            {error && (
                <p id={errorId} className="form-error" role="alert">{error}</p>
            )}
        </div>
    );
}
