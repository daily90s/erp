"use client";

import { useState, type FormEvent } from "react";
import Button from "./Button";

export interface SearchBarProps {
    onSearch: (keyword: string) => void;
    placeholder?: string;
    searchLabel?: string;
    defaultKeyword?: string;
    disabled?: boolean;
    loading?: boolean;
    className?: string;
}

/**
 * 기본 검색창.
 * 검색 버튼과 Enter 키 모두 같은 제출 경로를 사용한다.
 * 복합 조건 검색은 기존 업무별 컴포넌트에서 처리한다.
 */
export default function SearchBar({
    onSearch,
    placeholder = "검색어를 입력하세요.",
    searchLabel = "검색",
    defaultKeyword = "",
    disabled = false,
    loading = false,
    className,
}: SearchBarProps) {
    const [keyword, setKeyword] = useState(defaultKeyword);

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (disabled || loading) return;

        onSearch(keyword.trim());
    }

    return (
        <form
            role="search"
            onSubmit={handleSubmit}
            className={["search-container", className].filter(Boolean).join(" ")}
        >
            <input
                type="search"
                className="search-input"
                value={keyword}
                placeholder={placeholder}
                aria-label={placeholder}
                disabled={disabled || loading}
                onChange={(event) => setKeyword(event.target.value)}
            />
            <Button
                type="submit"
                variant="search"
                disabled={disabled}
                loading={loading}
            >
                {searchLabel}
            </Button>
        </form>
    );
}
