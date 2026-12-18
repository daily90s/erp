"use client";

import SearchBar from "@/components/common/SearchBar";

/** 검색 실행 결과를 기존 업무 화면에 전달한다. */
interface EmployeeSearchProps {
    onSearch: (keyword: string) => void;
}

/** 검색창과 Enter 키 제출은 공통 SearchBar에서 관리한다. */
export default function EmployeeSearch({ onSearch }: EmployeeSearchProps) {
    return (
        <SearchBar
            onSearch={onSearch}
            placeholder="사번 또는 사원명 검색"
            searchLabel="조회"
        />
    );
}
