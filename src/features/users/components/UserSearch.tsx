"use client";

import SearchBar from "@/components/common/SearchBar";
import Select from "@/components/common/Select";
import type { UserRegistrationFilter } from "../types";

/**
 * 사용자 관리 검색 조건
 * - 검색어 및 회원가입 상태를 각각 적용
 */
interface UserSearchProps {
    registrationFilter: UserRegistrationFilter;
    onRegistrationFilterChange: (value: UserRegistrationFilter) => void;
    onSearch: (keyword: string) => void;
}

/** 기존 공통 검색창과 회원가입 상태 필터를 함께 사용합니다. */
export default function UserSearch({
    registrationFilter,
    onRegistrationFilterChange,
    onSearch,
}: UserSearchProps) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1">
                <SearchBar
                    onSearch={onSearch}
                    placeholder="사번, 사원명, 로그인 아이디, 소속부서 검색"
                    searchLabel="검색"
                />
            </div>

            <Select
                aria-label="회원가입 상태"
                value={registrationFilter}
                onChange={(e) =>
                    onRegistrationFilterChange(e.target.value as UserRegistrationFilter)
                }
            >
                <option value="ALL">전체 가입 상태</option>
                <option value="REGISTERED">가입</option>
                <option value="UNREGISTERED">미가입</option>
                <option value="INCONSISTENT">확인 필요</option>
            </Select>
        </div>
    );
}
