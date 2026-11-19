"use client";

import { useState } from "react";

/**
 * 사원 검색 컴포넌트 Props
 */
interface EmployeeSearchProps {
    onSearch: (keyword: string) => void;
}

/**
 * 사원 검색 컴포넌트
 *
 * 사번 또는 사원명으로 사원을 검색합니다.
 */
export default function EmployeeSearch({
                                           onSearch,
                                       }: EmployeeSearchProps) {

    // 검색어 입력 상태
    const [keyword, setKeyword] = useState("");

    /**
     * 검색 실행
     */
    function handleSearch() {
        onSearch(keyword.trim());
    }

    return (
        <div className="search-container">

            {/* 검색어 입력 */}
            <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter") {
                        handleSearch();
                    }
                }}
                placeholder="사번 또는 사원명 검색"
                className="search-input"
            />

            {/* 조회 버튼 */}
            <button
                type="button"
                onClick={handleSearch}
                className="btn-search"
            >
                조회
            </button>

        </div>
    );
}