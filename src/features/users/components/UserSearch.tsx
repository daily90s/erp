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
            placeholder="사번, 사원명, 로그인 아이디, 소속부서 검색"
            searchLabel="검색"
        />
    );
}
