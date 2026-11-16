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
 *
 * @param onSearch - 검색 실행 함수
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
        <div className="flex items-center gap-3">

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
                className="w-72 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm outline-none focus:border-blue-500"
            />

            {/* 조회 버튼 */}
            <button
                type="button"
                onClick={handleSearch}
                className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
                조회
            </button>

        </div>
    );
}