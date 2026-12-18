import type { ComponentPropsWithRef } from "react";

/** option 및 optgroup은 호출자가 업무 데이터에 맞게 전달한다. */
export type SelectProps = ComponentPropsWithRef<"select">;

/** 공통 선택 입력창. 기존 HTML select의 동작을 유지한다. */
export default function Select({ className, children, ...selectProps }: SelectProps) {
    return (
        <select
            {...selectProps}
            className={["form-select", className].filter(Boolean).join(" ")}
        >
            {children}
        </select>
    );
}
