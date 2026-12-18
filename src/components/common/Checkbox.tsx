import type { ComponentPropsWithRef, ReactNode } from "react";

/**
 * 체크박스 속성.
 * label이 없는 경우 호출자가 aria-label 또는 외부 label을 제공한다.
 */
export interface CheckboxProps
    extends Omit<ComponentPropsWithRef<"input">, "type" | "children"> {
    label?: ReactNode;
    labelClassName?: string;
}

/** HTML 체크박스의 checked, defaultChecked, onChange 동작을 유지한다. */
export default function Checkbox({
    label,
    labelClassName,
    className,
    ...checkboxProps
}: CheckboxProps) {
    const input = (
        <input
            {...checkboxProps}
            type="checkbox"
            className={["form-checkbox", className].filter(Boolean).join(" ")}
        />
    );

    if (label === undefined) return input;

    return (
        <label
            className={["form-choice", labelClassName].filter(Boolean).join(" ")}
        >
            {input}
            <span>{label}</span>
        </label>
    );
}
