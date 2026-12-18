import { Info, Search } from "lucide-react";

import type { UserRoleUser } from "../types";

/**
 * 사용자 권한 관리 사용자 목록 Props
 */
interface UserRoleUserListProps {
    users: UserRoleUser[];
    loading: boolean;
    searchKeyword: string;
    selectedUserId: number | null;
    onSearch: (keyword: string) => void;
    onSelect: (user: UserRoleUser) => void;
}

/**
 * 사용자 권한 관리 사용자 목록 컴포넌트
 *
 * - 사용자 목록 및 전체 건수 표시
 * - 사번, 사원명, 로그인 아이디, 소속부서 검색
 * - 선택 사용자 행 강조
 * - 직접 부여된 권한 수 표시
 * - 테이블 내부 독립 스크롤
 */
export default function UserRoleUserList({
                                             users,
                                             loading,
                                             searchKeyword,
                                             selectedUserId,
                                             onSearch,
                                             onSelect,
                                         }: UserRoleUserListProps) {

    // 검색어 정규화
    const keyword = searchKeyword.trim().toLowerCase();

    // 사용자 목록 검색
    const filteredUsers = users.filter((user) => {

        const employee = user.employees;

        return (
            employee.employee_number
                .toLowerCase()
                .includes(keyword) ||

            employee.employee_name
                .toLowerCase()
                .includes(keyword) ||

            (employee.departments?.department_name ?? "")
                .toLowerCase()
                .includes(keyword) ||

            user.login_id
                .toLowerCase()
                .includes(keyword)
        );
    });

    return (
        <section className="flex min-h-0 min-w-0 flex-col rounded-lg border border-slate-300 bg-white">

            {/* 사용자 목록 제목 및 검색 영역 */}
            <div className="shrink-0 px-5 pb-4 pt-4">

                {/* 사용자 목록 제목 및 전체 건수 */}
                <div className="flex items-center justify-between gap-2">

                    <h2 className="text-lg font-semibold">
                        사용자 목록
                    </h2>

                    <span className="shrink-0 text-sm text-slate-600">
                        총 {users.length}명
                    </span>

                </div>

                {/* 사용자 검색 */}
                <div className="relative mt-4">

                    <Search
                        size={18}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-600"
                    />

                    <input
                        type="text"
                        value={searchKeyword}
                        onChange={(event) =>
                            onSearch(event.target.value)
                        }
                        placeholder="사번, 사원명, 로그인 아이디, 소속부서 검색"
                        aria-label="사용자 검색"
                        className="w-full rounded-md border border-slate-300 py-2 pl-10 pr-3 text-sm outline-none focus:border-blue-500"
                    />

                </div>

            </div>

            {/* 사용자 목록 테이블 */}
            <div className="min-h-0 flex-1 overflow-auto">

                <table className="w-full border-collapse text-sm">

                    {/* 테이블 헤더 */}
                    <thead className="sticky top-0 z-10 bg-slate-100">

                    <tr className="border-y border-slate-200">

                        <th className="px-3 py-3 text-left font-semibold">
                            사번
                        </th>

                        <th className="px-3 py-3 text-left font-semibold">
                            사원명
                        </th>

                        <th className="px-3 py-3 text-left font-semibold">
                            로그인 아이디
                        </th>

                        <th className="px-3 py-3 text-left font-semibold">
                            소속부서
                        </th>

                        <th className="px-3 py-3 text-center font-semibold">

                            <div className="flex items-center justify-center gap-1 whitespace-nowrap">

                                권한 수

                                <span
                                    title="기본 USER 및 상속 권한을 제외한 직접 부여 권한 수입니다."
                                    className="cursor-help"
                                >
                                    <Info size={15} />
                                </span>

                            </div>

                        </th>

                    </tr>

                    </thead>

                    {/* 테이블 본문 */}
                    <tbody>

                    {loading ? (
                        <tr>
                            <td
                                colSpan={5}
                                className="px-4 py-10 text-center text-slate-500"
                            >
                                사용자 목록을 불러오는 중입니다.
                            </td>
                        </tr>

                    ) : filteredUsers.length === 0 ? (
                        <tr>
                            <td
                                colSpan={5}
                                className="px-4 py-10 text-center text-slate-500"
                            >
                                조회된 사용자가 없습니다.
                            </td>
                        </tr>

                    ) : (
                        filteredUsers.map((user) => {

                            // 현재 선택된 사용자 여부
                            const isSelected =
                                selectedUserId === user.user_id;

                            return (
                                <tr
                                    key={user.user_id}
                                    tabIndex={0}
                                    aria-selected={isSelected}
                                    onClick={() => onSelect(user)}
                                    onKeyDown={(event) => {
                                        if (
                                            event.key === "Enter" ||
                                            event.key === " "
                                        ) {
                                            event.preventDefault();
                                            onSelect(user);
                                        }
                                    }}
                                    className={`cursor-pointer border-b border-slate-200 transition-colors ${
                                        isSelected
                                            ? "bg-blue-100 font-semibold text-blue-700"
                                            : "hover:bg-slate-50"
                                    }`}
                                >

                                    {/* 사번 */}
                                    <td className="whitespace-nowrap px-3 py-4">
                                        {user.employees.employee_number}
                                    </td>

                                    {/* 사원명 */}
                                    <td className="whitespace-nowrap px-3 py-4">
                                        {user.employees.employee_name}
                                    </td>

                                    {/* 로그인 아이디 */}
                                    <td className="whitespace-nowrap px-3 py-4">
                                        {user.login_id}
                                    </td>

                                    {/* 소속부서 */}
                                    <td className="whitespace-nowrap px-3 py-4">
                                        {
                                            user.employees.departments
                                                ?.department_name ?? "-"
                                        }
                                    </td>

                                    {/* 직접 부여 권한 수 */}
                                    <td className="whitespace-nowrap px-3 py-4 text-center">
                                        {user.role_count}개
                                    </td>

                                </tr>
                            );
                        })
                    )}

                    </tbody>

                </table>

            </div>

        </section>
    );
}
