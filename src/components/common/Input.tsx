import type { ComponentPropsWithRef } from "react";

/** HTML 입력창 속성 및 ref를 그대로 전달한다. */
export type InputProps = ComponentPropsWithRef<"input">;

/**
 * 공통 단일 행 입력창.
 * 값, 입력 제한, 유효성 검증은 업무 화면 또는 FormField가 담당한다.
 */
export default function Input({
    type = "text",
    className,
    ...inputProps
}: InputProps) {
    return (
        <input
            {...inputProps}
            type={type}
            className={["form-input", className].filter(Boolean).join(" ")}
        />
    );
}
