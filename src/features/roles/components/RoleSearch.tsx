"use client";

import { useState } from "react";

interface RoleSearchProps {
    onSearch: (keyword: string) => void;
}

/**
 * 권한 검색 컴포넌트
 */
export default function RoleSearch({ onSearch }: RoleSearchProps) {
    const [keyword, setKeyword] = useState("");

    return (
        <div className="search-container">

            {/* 검색어 입력 */}
            <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter") {
                        onSearch(keyword.trim());
                    }
                }}
                placeholder="권한 코드 또는 권한명 검색"
                className="search-input"
            />

            {/* 검색 버튼 */}
            <button
                type="button"
                onClick={() => onSearch(keyword.trim())}
                className="btn-search"
            >
                검색
            </button>

        </div>
    );
}