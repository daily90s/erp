"use client";

import SearchBar from "@/components/common/SearchBar";

interface RoleSearchProps { onSearch: (keyword: string) => void; }

/** 권한 코드 또는 권한명 검색을 공통 검색창으로 처리한다. */
export default function RoleSearch({ onSearch }: RoleSearchProps) {
    return <SearchBar onSearch={onSearch} placeholder="권한 코드 또는 권한명 검색" />;
}
