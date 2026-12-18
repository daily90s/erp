import type { ComponentPropsWithRef } from "react";

/** 여러 줄 입력창의 기존 HTML 속성과 ref를 지원한다. */
export type TextareaProps = ComponentPropsWithRef<"textarea">;

/** 공통 다중 행 입력창. 내용과 입력 제한은 호출자가 관리한다. */
export default function Textarea({ className, ...textareaProps }: TextareaProps) {
    return (
        <textarea
            {...textareaProps}
            className={["form-textarea", className].filter(Boolean).join(" ")}
        />
    );
}
