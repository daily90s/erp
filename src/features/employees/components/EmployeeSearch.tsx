"use client";

import { useState, type FormEvent } from "react";
import Button from "@/components/common/Button";
import Select from "@/components/common/Select";
import type { EmployeeRegistrationFilter } from "../types";

/** 사원 검색 조건 및 로그인 ID 조회 권한 */
interface EmployeeSearchProps {
    canReadPersonal: boolean;
    onSearch: (keyword: string, registrationStatus: EmployeeRegistrationFilter) => void;
}

/**
 * 사원 검색창과 가입 상태 필터
 *
 * 검색 버튼 및 Enter 키 입력 시 두 조건을 함께 제출합니다.
 */
export default function EmployeeSearch({
    canReadPersonal,
    onSearch,
}: EmployeeSearchProps) {

    const [keyword, setKeyword] = useState("");
    const [registrationStatus, setRegistrationStatus] =
        useState<EmployeeRegistrationFilter>("ALL");

    const placeholder = canReadPersonal
        ? "사번, 사원명, 로그인 ID 검색"
        : "사번 또는 사원명 검색";

    /** 현재 검색 조건을 전달합니다. */
    function handleSearch(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        onSearch(keyword.trim(), registrationStatus);
    }

    /** 검색어 및 가입 상태를 전체 조회 조건으로 초기화합니다. */
    function handleReset() {
        setKeyword("");
        setRegistrationStatus("ALL");
        onSearch("", "ALL");
    }

    return (
        <form
            role="search"
            onSubmit={handleSearch}
            className="search-container"
        >
            <input
                type="search"
                className="search-input"
                value={keyword}
                placeholder={placeholder}
                aria-label={placeholder}
                onChange={(event) => setKeyword(event.target.value)}
            />

            <div className="flex shrink-0 items-center gap-2">
                <label
                    htmlFor="employee-registration-status"
                    className="whitespace-nowrap"
                >
                    가입 상태
                </label>

                <div className="w-32">
                    <Select
                        id="employee-registration-status"
                        value={registrationStatus}
                        onChange={(event) =>
                            setRegistrationStatus(
                                event.target.value as EmployeeRegistrationFilter
                            )
                        }
                    >
                        <option value="ALL">전체</option>
                        <option value="Y">가입 완료</option>
                        <option value="N">미가입</option>
                    </Select>
                </div>
            </div>

            <Button type="submit" variant="search">조회</Button>
            <Button type="button" variant="secondary" onClick={handleReset}>
                초기화
            </Button>
        </form>
    );
}
