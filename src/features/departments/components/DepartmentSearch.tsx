"use client";

import SearchBar from "@/components/common/SearchBar";

/** 검색 실행 결과를 기존 업무 화면에 전달한다. */
interface DepartmentSearchProps {
    onSearch: (keyword: string) => void;
}

/** 검색창과 Enter 키 제출은 공통 SearchBar에서 관리한다. */
export default function DepartmentSearch({ onSearch }: DepartmentSearchProps) {
    return (
        <SearchBar
            onSearch={onSearch}
            placeholder="부서명 또는 부서코드로 검색하세요."
            searchLabel="검색"
        />
    );
}
