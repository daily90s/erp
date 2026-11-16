"use client";

import { useState } from "react";

/**
 * 부서 검색 컴포넌트 속성
 */
interface DepartmentSearchProps {
    onSearch: (keyword: string) => void;
}

/**
 * 부서 검색 컴포넌트
 *
 * 부서 코드 또는 부서명을 입력받아
 * 검색 버튼 클릭 시 부모 컴포넌트에 검색어를 전달합니다.
 *
 * @param onSearch - 검색 실행 함수
 */
export default function DepartmentSearch({
                                             onSearch,
                                         }: DepartmentSearchProps) {
    // 검색어 입력 상태
    const [keyword, setKeyword] = useState("");

    /**
     * 검색 실행
     *
     * 입력한 검색어의 앞뒤 공백을 제거하고
     * 부모 컴포넌트에 전달합니다.
     */
    function handleSearch(): void {
        onSearch(keyword.trim());
    }

    return (
        <div className="mb-4 flex items-center gap-3">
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
                placeholder="부서명 또는 부서코드로 검색하세요."
                className="w-full max-w-md rounded-md border border-slate-300 px-4 py-2 text-sm"
            />

            {/* 검색 버튼 */}
            <button
                type="button"
                onClick={handleSearch}
                className="rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
                검색
            </button>
        </div>
    );
}