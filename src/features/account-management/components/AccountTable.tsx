"use client";

import type {
    UserAccount,
    AccountLockStatus,
} from "@/features/account-management/types";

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
    users: UserAccount[];
    loading: boolean;
    disabled?: boolean;
    selectedUserId: number | null;
    onSelect: (userId: number) => void;
}

/**
 * 계정 관련 일시 표시
 *
 * - 마지막 로그인 일시
 * - 마지막 로그인 실패 일시
 * - 잠금 시작 일시
 * - 잠금 만료 일시
 *
 * 기록이 없거나 유효하지 않은 일시는 "-"로 표시한다.
 * 모든 일시는 한국 표준시(KST)를 기준으로 표시한다.
 */
function formatAccountDate(value: string | null): string {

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
 * 계정 잠금 상태별 표시 정보
 *
 * NORMAL    : 현재 잠금 상태가 아닌 계정
 * PERMANENT : 영구 잠금 계정
 * TEMPORARY : 유효한 일시적 잠금 계정
 *
 * 계정 활성 상태와 잠금 상태는 서로 독립적이다.
 *
 * DB에 저장된 is_locked 값이 아닌
 * 서버에서 계산한 account_lock_status를 기준으로 표시한다.
 */
const ACCOUNT_LOCK_STATUS_DISPLAY: Record<
    AccountLockStatus,
    {
        label: string;
        className: string;
    }
> = {
    NORMAL: {
        label: "정상",
        className: "bg-green-100 text-green-700",
    },
    PERMANENT: {
        label: "영구 잠금",
        className: "bg-red-100 text-red-700",
    },
    TEMPORARY: {
        label: "일시적 잠금",
        className: "bg-orange-100 text-orange-700",
    },
};

/**
 * 관리자 계정 목록 컴포넌트
 *
 * - 사번, 사원명, 부서명, 로그인 ID 표시
 * - 계정 활성 및 비활성 상태 표시
 * - 현재 유효한 계정 잠금 상태 표시
 * - 로그인 실패 횟수 표시
 * - 마지막 로그인 실패 일시 표시
 * - 잠금 시작 및 만료 일시 표시
 * - 마지막 로그인 일시 표시
 * - 단일 계정 선택
 * - 선택된 행의 배경색 강조
 * - 조회 중 및 검색 결과 없음 처리
 *
 * 계정 상태 변경, 잠금 해제 및 페이지네이션은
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

            <table
                className="
                    w-full min-w-[1500px]
                    table-fixed border-collapse text-sm
                "
            >

                {/* 컬럼별 너비 설정 */}
                <colgroup>
                    <col className="w-[7%]" />
                    <col className="w-[7%]" />
                    <col className="w-[10%]" />
                    <col className="w-[10%]" />
                    <col className="w-[6%]" />
                    <col className="w-[8%]" />
                    <col className="w-[8%]" />
                    <col className="w-[11%]" />
                    <col className="w-[11%]" />
                    <col className="w-[11%]" />
                    <col className="w-[11%]" />
                </colgroup>

                {/* 테이블 헤더 */}
                <thead className="border-y border-slate-200 bg-slate-50">

                <tr className="h-12 text-center font-medium text-slate-600">
                    <th scope="col">사번</th>
                    <th scope="col">사원명</th>
                    <th scope="col">부서명</th>
                    <th scope="col">로그인 ID</th>
                    <th scope="col">계정 상태</th>
                    <th scope="col">잠금 상태</th>
                    <th scope="col">로그인 실패 횟수</th>
                    <th scope="col">마지막 로그인 실패</th>
                    <th scope="col">잠금 시작 일시</th>
                    <th scope="col">잠금 만료 일시</th>
                    <th scope="col">마지막 로그인</th>
                </tr>

                </thead>

                <tbody>

                {/* 계정 목록 조회 중 */}
                {loading ? (

                    <tr>
                        <td
                            colSpan={11}
                            className="h-40 text-center text-slate-500"
                        >
                            계정 목록을 불러오는 중입니다.
                        </td>
                    </tr>

                ) : users.length === 0 ? (

                    /* 조회 결과 없음 */
                    <tr>
                        <td
                            colSpan={11}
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

                        /**
                         * 현재 유효한 계정 잠금 상태 표시 정보
                         *
                         * 일시적 잠금 시간이 만료된 계정은
                         * 목록 조회 시 서버에서 NORMAL로 반환한다.
                         */
                        const lockStatusDisplay =
                            ACCOUNT_LOCK_STATUS_DISPLAY[
                                user.account_lock_status
                                ];

                        /**
                         * 현재 유효한 잠금 여부
                         *
                         * DB의 원본 is_locked 값이 아니라
                         * 서버에서 계산한 잠금 상태를 사용한다.
                         */
                        const isCurrentlyLocked =
                            user.account_lock_status !== "NORMAL";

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

                                {/* 현재 유효한 계정 잠금 상태 */}
                                <td className="px-3">

                                    <span
                                        className={`
                                            inline-flex items-center
                                            justify-center rounded-full
                                            whitespace-nowrap
                                            px-3 py-1 text-xs font-medium

                                            ${lockStatusDisplay.className}
                                        `}
                                    >
                                        {lockStatusDisplay.label}
                                    </span>

                                </td>

                                {/* 로그인 실패 횟수 */}
                                <td
                                    className={`
                                        whitespace-nowrap px-3
                                        font-medium tabular-nums

                                        ${isCurrentlyLocked
                                        ? "text-red-600"
                                        : "text-slate-600"
                                    }
                                    `}
                                >
                                    {user.login_fail_count} / 5
                                </td>

                                {/* 마지막 로그인 실패 일시 */}
                                <td className="whitespace-nowrap px-3 text-slate-600">
                                    {formatAccountDate(
                                        user.last_login_fail_dt
                                    )}
                                </td>

                                {/* 현재 잠금 시작 일시 */}
                                <td className="whitespace-nowrap px-3 text-slate-600">
                                    {isCurrentlyLocked
                                        ? formatAccountDate(
                                            user.locked_dt
                                        )
                                        : "-"
                                    }
                                </td>

                                {/* 현재 잠금 만료 일시 */}
                                <td className="whitespace-nowrap px-3 text-slate-600">
                                    {user.account_lock_status === "TEMPORARY"
                                        ? formatAccountDate(
                                            user.lock_expire_dt
                                        )
                                        : "-"
                                    }
                                </td>

                                {/* 마지막 로그인 일시 */}
                                <td className="whitespace-nowrap px-3 text-slate-600">
                                    {formatAccountDate(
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