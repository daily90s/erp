"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import type { AccountLockStatus } from "@/features/account-management/types";

/**
 * 계정 상태 검색 조건
 *
 * ALL      : 전체 계정
 * ACTIVE   : 활성 계정
 * INACTIVE : 비활성 계정
 */
export type AccountStatusFilter =
    | "ALL"
    | "ACTIVE"
    | "INACTIVE";

/**
 * 계정 잠금 상태 검색 조건
 *
 * ALL       : 전체 계정
 * NORMAL    : 잠금 상태가 아닌 계정
 * PERMANENT : 영구 잠금 계정
 * TEMPORARY : 일시적 잠금 계정
 *
 * 계정 관리 전용 사용자 타입에 정의된
 * AccountLockStatus를 재사용합니다.
 *
 * 계정 활성 상태와 잠금 상태는
 * 서로 독립적인 검색 조건으로 관리합니다.
 */
export type AccountLockStatusFilter =
    | "ALL"
    | AccountLockStatus;

/**
 * 계정 검색 조건
 *
 * keyword    : 검색어
 * status     : 계정 활성 상태
 * lockStatus : 현재 유효한 계정 잠금 상태
 */
export interface AccountSearchCondition {
    keyword: string;
    status: AccountStatusFilter;
    lockStatus: AccountLockStatusFilter;
}

/**
 * 계정 검색 컴포넌트 Props
 *
 * onSearch : 부모 페이지에 검색 조건 전달
 * disabled : 계정 조회 및 상태 변경 중 입력 제한
 */
interface AccountSearchProps {
    onSearch: (condition: AccountSearchCondition) => void;
    disabled?: boolean;
}

/**
 * 관리자 계정 관리 검색 컴포넌트
 *
 * - 사번, 사원명, 로그인 ID, 부서명 검색
 * - 계정 활성 상태 필터링
 * - 계정 잠금 상태 필터링
 * - 계정 활성 상태와 잠금 상태 독립 검색
 * - 검색 조건 초기화
 * - Enter 키 검색 지원
 * - Tailwind CSS 기반 화면 구성
 *
 * 실제 계정 목록 필터링은 부모 페이지에서 처리한다.
 */
export default function AccountSearch({
                                          onSearch,
                                          disabled = false,
                                      }: AccountSearchProps) {

    /**
     * 검색어 입력 상태
     */
    const [keyword, setKeyword] = useState("");

    /**
     * 계정 상태 선택값
     */
    const [status, setStatus] =
        useState<AccountStatusFilter>("ALL");

    /**
     * 계정 잠금 상태 선택값
     *
     * 최초 화면에서는 잠금 여부와 관계없이
     * 모든 계정을 조회할 수 있도록 ALL을 사용합니다.
     */
    const [lockStatus, setLockStatus] =
        useState<AccountLockStatusFilter>("ALL");

    /**
     * 검색 실행
     *
     * 검색 버튼 클릭 또는 Enter 키 입력 시 실행한다.
     * 입력된 검색 조건을 부모 페이지에 전달한다.
     *
     * 계정 활성 상태와 잠금 상태를 함께 전달하여
     * 부모 페이지에서 복합 검색을 처리할 수 있도록 한다.
     */
    function handleSearch(event: FormEvent<HTMLFormElement>) {

        event.preventDefault();

        if (disabled) {
            return;
        }

        onSearch({
            keyword: keyword.trim(),
            status,
            lockStatus,
        });
    }

    /**
     * 검색 조건 초기화
     *
     * 입력된 검색어, 계정 상태 및 잠금 상태를 초기화하고
     * 부모 페이지에도 초기 검색 조건을 전달한다.
     */
    function handleReset() {

        if (disabled) {
            return;
        }

        setKeyword("");
        setStatus("ALL");
        setLockStatus("ALL");

        onSearch({
            keyword: "",
            status: "ALL",
            lockStatus: "ALL",
        });
    }

    return (
        <form
            onSubmit={handleSearch}
            className="rounded-lg border border-slate-200 bg-white p-5"
        >
            <div className="flex items-end gap-4">

                {/* 검색어 입력 영역 */}
                <div className="min-w-0 flex-1">

                    <label
                        htmlFor="account-search-keyword"
                        className="mb-2 block text-sm font-medium text-slate-700"
                    >
                        검색어
                    </label>

                    <input
                        id="account-search-keyword"
                        type="text"
                        value={keyword}
                        onChange={(event) =>
                            setKeyword(event.target.value)
                        }
                        placeholder="사번, 사원명, 로그인 ID, 부서명"
                        disabled={disabled}
                        className="
                            h-10 w-full rounded-md
                            border border-slate-300
                            bg-white px-3 text-sm
                            text-slate-900
                            placeholder:text-slate-400
                            outline-none transition-colors
                            focus:border-blue-500
                            focus:ring-2 focus:ring-blue-100
                            disabled:cursor-not-allowed
                            disabled:bg-slate-100
                        "
                    />

                </div>

                {/* 계정 상태 선택 영역 */}
                <div className="w-44 shrink-0">

                    <label
                        htmlFor="account-search-status"
                        className="mb-2 block text-sm font-medium text-slate-700"
                    >
                        계정 상태
                    </label>

                    <select
                        id="account-search-status"
                        value={status}
                        onChange={(event) =>
                            setStatus(
                                event.target.value as AccountStatusFilter
                            )
                        }
                        disabled={disabled}
                        className="
                            h-10 w-full rounded-md
                            border border-slate-300
                            bg-white px-3 text-sm
                            text-slate-700
                            outline-none transition-colors
                            focus:border-blue-500
                            focus:ring-2 focus:ring-blue-100
                            disabled:cursor-not-allowed
                            disabled:bg-slate-100
                        "
                    >
                        <option value="ALL">전체</option>
                        <option value="ACTIVE">활성</option>
                        <option value="INACTIVE">비활성</option>
                    </select>

                </div>

                {/* 계정 잠금 상태 선택 영역 */}
                <div className="w-44 shrink-0">

                    <label
                        htmlFor="account-search-lock-status"
                        className="mb-2 block text-sm font-medium text-slate-700"
                    >
                        잠금 상태
                    </label>

                    <select
                        id="account-search-lock-status"
                        value={lockStatus}
                        onChange={(event) =>
                            setLockStatus(
                                event.target.value as AccountLockStatusFilter
                            )
                        }
                        disabled={disabled}
                        className="
                            h-10 w-full rounded-md
                            border border-slate-300
                            bg-white px-3 text-sm
                            text-slate-700
                            outline-none transition-colors
                            focus:border-blue-500
                            focus:ring-2 focus:ring-blue-100
                            disabled:cursor-not-allowed
                            disabled:bg-slate-100
                        "
                    >
                        <option value="ALL">전체</option>
                        <option value="NORMAL">정상</option>
                        <option value="PERMANENT">영구 잠금</option>
                        <option value="TEMPORARY">일시적 잠금</option>
                    </select>

                </div>

                {/* 검색 및 초기화 버튼 영역 */}
                <div className="flex shrink-0 items-center gap-2">

                    <button
                        type="button"
                        onClick={handleReset}
                        disabled={disabled}
                        className="
                            h-10 rounded-md
                            border border-slate-300
                            bg-white px-5 text-sm
                            font-medium text-slate-700
                            transition-colors
                            hover:bg-slate-50
                            disabled:cursor-not-allowed
                            disabled:opacity-50
                        "
                    >
                        초기화
                    </button>

                    <button
                        type="submit"
                        disabled={disabled}
                        className="
                            h-10 rounded-md
                            bg-blue-600 px-5 text-sm
                            font-medium text-white
                            transition-colors
                            hover:bg-blue-700
                            disabled:cursor-not-allowed
                            disabled:opacity-50
                        "
                    >
                        검색
                    </button>

                </div>

            </div>
        </form>
    );
}