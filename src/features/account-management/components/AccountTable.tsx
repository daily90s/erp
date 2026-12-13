"use client";

import type { User } from "@/features/users/types";

/**
 * 계정 목록 컴포넌트 Props
 *
 * users          : 현재 페이지에 표시할 계정 목록
 * loading        : 계정 목록 조회 중 여부
 * disabled       : 계정 선택 제한 여부
 * selectedUserId : 현재 선택된 사용자 ID
 * onSelect       : 사용자 선택 시 부모 페이지에 전달
 */
interface AccountTableProps {
    users: User[];
    loading: boolean;
    disabled?: boolean;
    selectedUserId: number | null;
    onSelect: (userId: number) => void;
}

/**
 * 마지막 로그인 일시 표시
 *
 * 로그인 이력이 없는 계정은 "-"로 표시한다.
 * 로그인 일시는 한국 표준시(KST)를 기준으로 표시한다.
 */
function formatLastLoginDate(value: string | null): string {

    if (!value) {
        return "-";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "-";
    }

    return new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).format(date);
}

/**
 * 관리자 계정 목록 컴포넌트
 *
 * - 사번, 사원명, 부서명, 로그인 ID 표시
 * - 계정 활성 및 비활성 상태 표시
 * - 마지막 로그인 일시 표시
 * - 단일 계정 선택
 * - 선택된 행의 배경색 강조
 * - 조회 중 및 검색 결과 없음 처리
 *
 * 계정 상태 변경과 페이지네이션은
 * 부모 페이지에서 처리한다.
 */
export default function AccountTable({
                                         users,
                                         loading,
                                         disabled = false,
                                         selectedUserId,
                                         onSelect,
                                     }: AccountTableProps) {

    return (
        <div className="w-full overflow-x-auto">

            <table className="w-full table-fixed border-collapse text-sm">

                {/* 컬럼별 너비 설정 */}
                <colgroup>
                    <col className="w-[12%]" />
                    <col className="w-[15%]" />
                    <col className="w-[18%]" />
                    <col className="w-[20%]" />
                    <col className="w-[13%]" />
                    <col className="w-[22%]" />
                </colgroup>

                {/* 테이블 헤더 */}
                <thead className="border-y border-slate-200 bg-slate-50">

                <tr className="h-12 text-center font-medium text-slate-600">
                    <th scope="col">사번</th>
                    <th scope="col">사원명</th>
                    <th scope="col">부서명</th>
                    <th scope="col">로그인 ID</th>
                    <th scope="col">계정 상태</th>
                    <th scope="col">마지막 로그인</th>
                </tr>

                </thead>

                <tbody>

                {/* 계정 목록 조회 중 */}
                {loading ? (

                    <tr>
                        <td
                            colSpan={6}
                            className="h-40 text-center text-slate-500"
                        >
                            계정 목록을 불러오는 중입니다.
                        </td>
                    </tr>

                ) : users.length === 0 ? (

                    /* 조회 결과 없음 */
                    <tr>
                        <td
                            colSpan={6}
                            className="h-40 text-center text-slate-500"
                        >
                            조회된 계정이 없습니다.
                        </td>
                    </tr>

                ) : (

                    /* 계정 목록 출력 */
                    users.map((user) => {

                        /**
                         * 현재 행의 선택 여부
                         */
                        const isSelected =
                            selectedUserId === user.user_id;

                        /**
                         * 소속 부서가 없는 경우 "-" 표시
                         */
                        const departmentName =
                            user.employees.departments
                                ?.department_name ?? "-";

                        return (
                            <tr
                                key={user.user_id}
                                tabIndex={disabled ? -1 : 0}
                                aria-disabled={disabled}
                                onClick={() => {

                                    if (!disabled) {
                                        onSelect(user.user_id);
                                    }

                                }}
                                onKeyDown={(event) => {

                                    /**
                                     * 키보드를 이용한 계정 선택
                                     *
                                     * Enter 또는 Space 입력 시
                                     * 해당 계정을 선택한다.
                                     */
                                    if (
                                        !disabled &&
                                        (
                                            event.key === "Enter" ||
                                            event.key === " "
                                        )
                                    ) {
                                        event.preventDefault();

                                        onSelect(user.user_id);
                                    }

                                }}
                                className={`
                                        h-14 border-b border-slate-200
                                        text-center text-slate-700
                                        transition-colors
                                        focus-visible:outline-2
                                        focus-visible:-outline-offset-2
                                        focus-visible:outline-blue-500

                                        ${disabled
                                    ? "cursor-not-allowed"
                                    : "cursor-pointer"
                                }

                                        ${isSelected
                                    ? "bg-blue-100"
                                    : disabled
                                        ? "bg-white"
                                        : "bg-white hover:bg-slate-50"
                                }
                                    `}
                            >

                                {/* 사번 */}
                                <td
                                    className="truncate px-3"
                                    title={user.employees.employee_number}
                                >
                                    {user.employees.employee_number}
                                </td>

                                {/* 사원명 */}
                                <td
                                    className="truncate px-3 font-medium"
                                    title={user.employees.employee_name}
                                >
                                    {user.employees.employee_name}
                                </td>

                                {/* 부서명 */}
                                <td
                                    className="truncate px-3"
                                    title={departmentName}
                                >
                                    {departmentName}
                                </td>

                                {/* 로그인 ID */}
                                <td
                                    className="truncate px-3"
                                    title={user.login_id}
                                >
                                    {user.login_id}
                                </td>

                                {/* 계정 활성 상태 */}
                                <td className="px-3">

                                        <span
                                            className={`
                                                inline-flex items-center
                                                justify-center rounded-full
                                                px-3 py-1 text-xs font-medium

                                                ${user.is_active
                                                ? "bg-green-100 text-green-700"
                                                : "bg-slate-100 text-slate-500"
                                            }
                                            `}
                                        >
                                            {user.is_active
                                                ? "활성"
                                                : "비활성"
                                            }
                                        </span>

                                </td>

                                {/* 마지막 로그인 일시 */}
                                <td className="whitespace-nowrap px-3 text-slate-600">
                                    {formatLastLoginDate(
                                        user.last_login_dt
                                    )}
                                </td>

                            </tr>
                        );
                    })
                )}

                </tbody>

            </table>

        </div>
    );
}