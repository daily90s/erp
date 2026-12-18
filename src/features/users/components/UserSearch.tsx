"use client";

import SearchBar from "@/components/common/SearchBar";

/** 검색 실행 결과를 기존 업무 화면에 전달한다. */
interface UserSearchProps {
    onSearch: (keyword: string) => void;
}

/** 검색창과 Enter 키 제출은 공통 SearchBar에서 관리한다. */
export default function UserSearch({ onSearch }: UserSearchProps) {
    return (
        <SearchBar
            onSearch={onSearch}
            placeholder="로그인 ID 또는 사원명을 입력하세요."
            searchLabel="검색"
        />
    );
}
