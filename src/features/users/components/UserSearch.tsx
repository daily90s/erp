"use client";

import { useState } from "react";
import type { KeyboardEvent } from "react";

/**
 * 사용자 검색 컴포넌트 Props
 */
interface UserSearchProps {
    onSearch: (keyword: string) => void;
}

/**
 * 사용자 검색 컴포넌트
 *
 * 로그인 ID 또는 사원명으로 사용자를 검색합니다.
 */
export default function UserSearch({
                                       onSearch,
                                   }: UserSearchProps) {

    // 검색어 상태
    const [keyword, setKeyword] = useState("");

    /**
     * 검색 실행
     */
    function handleSearch() {
        onSearch(keyword.trim());
    }

    /**
     * Enter 키 검색 처리
     */
    function handleKeyDown(
        e: KeyboardEvent<HTMLInputElement>
    ) {
        if (e.key === "Enter") {
            handleSearch();
        }
    }

    return (
        <div className="search-container">

            {/* 검색어 입력 */}
            <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="로그인 ID 또는 사원명을 입력하세요."
                className="search-input"
            />

            {/* 검색 버튼 */}
            <button
                type="button"
                onClick={handleSearch}
                className="btn-search"
            >
                검색
            </button>

        </div>
    );
}