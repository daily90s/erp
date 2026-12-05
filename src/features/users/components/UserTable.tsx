"use client";

import type { User } from "../types";

/**
 * 사용자 목록 컴포넌트 Props
 */
interface UserTableProps {
    users: User[];
    loading: boolean;
    canUpdate: boolean;
    isAdmin: boolean;
    currentUserId: number | null;
    onEdit: (user: User) => void;
    onDeactivate: (user: User) => void;
}

/**
 * 사용자 목록 컴포넌트
 *
 * 사용자 계정 및 소속 사원 정보를 표시합니다.
 *
 * 상세 기능 권한 및 관리자 계정 보호 정책에 따라
 * 사용자 수정 및 비활성화 버튼을 제어합니다.
 */
export default function UserTable({
                                      users,
                                      loading,
                                      canUpdate,
                                      isAdmin,
                                      currentUserId,
                                      onEdit,
                                      onDeactivate,
                                  }: UserTableProps) {

    // 관리 권한에 따라 테이블 컬럼 수 결정
    const columnCount = canUpdate ? 7 : 6;

    /**
     * 대상 사용자 계정의 수정 가능 여부 확인
     *
     * ADMIN 계정은 ADMIN만 수정할 수 있습니다.
     *
     * @param user - 수정 대상 사용자
     */
    function canEditUser(user: User): boolean {

        if (!canUpdate) {
            return false;
        }

        // 대상 사용자의 ADMIN 권한 보유 여부
        const isTargetAdmin = user.user_roles.some(
            (item) => item.roles.role_code === "ADMIN"
        );

        // ADMIN 계정 보호
        if (isTargetAdmin && !isAdmin) {
            return false;
        }

        return true;
    }

    /**
     * 대상 사용자 계정의 비활성화 가능 여부 확인
     *
     * 자신의 계정은 비활성화할 수 없습니다.
     *
     * @param user - 비활성화 대상 사용자
     */
    function canDeactivateUser(user: User): boolean {

        return (
            canEditUser(user) &&
            user.is_active &&
            currentUserId !== null &&
            user.user_id !== currentUserId
        );
    }

    return (
        <div className="table-container">
            <table className="data-table">

                {/* 테이블 헤더 */}
                <thead>
                <tr>
                    <th>번호</th>
                    <th>사번</th>
                    <th>사원명</th>
                    <th>로그인 ID</th>
                    <th>권한</th>
                    <th className="text-center">계정 상태</th>

                    {/* 사용자 수정 권한 보유 시 관리 컬럼 표시 */}
                    {canUpdate && (
                        <th className="text-center">관리</th>
                    )}
                </tr>
                </thead>

                {/* 테이블 본문 */}
                <tbody>
                {loading ? (
                    <tr>
                        <td
                            colSpan={columnCount}
                            className="table-empty"
                        >
                            사용자 목록을 불러오는 중입니다.
                        </td>
                    </tr>
                ) : users.length === 0 ? (
                    <tr>
                        <td
                            colSpan={columnCount}
                            className="table-empty"
                        >
                            조회된 사용자가 없습니다.
                        </td>
                    </tr>
                ) : (
                    users.map((user) => (
                        <tr key={user.user_id}>

                            {/* 사용자 번호 */}
                            <td>{user.user_id}</td>

                            {/* 사번 */}
                            <td>
                                {user.employees.employee_number}
                            </td>

                            {/* 사원명 */}
                            <td>
                                {user.employees.employee_name}
                            </td>

                            {/* 로그인 ID */}
                            <td className="font-medium">
                                {user.login_id}
                            </td>

                            {/* 사용자 권한 */}
                            <td>
                                {user.user_roles.length > 0
                                    ? user.user_roles
                                        .map(
                                            (item) =>
                                                item.roles.role_name
                                        )
                                        .join(", ")
                                    : "미지정"}
                            </td>

                            {/* 계정 상태 */}
                            <td className="text-center">
                                {user.is_active ? (
                                    <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-700">
                                        활성
                                    </span>
                                ) : (
                                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">
                                        비활성
                                    </span>
                                )}
                            </td>

                            {/* 사용자 관리 버튼 */}
                            {canUpdate && (
                                <td className="text-center">
                                    <div className="table-actions">

                                        {/* 수정 가능한 계정만 수정 버튼 표시 */}
                                        {canEditUser(user) && (
                                            <button
                                                type="button"
                                                onClick={() => onEdit(user)}
                                                className="btn-edit"
                                            >
                                                수정
                                            </button>
                                        )}

                                        {/* 비활성화 가능한 계정만 버튼 표시 */}
                                        {canDeactivateUser(user) && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onDeactivate(user)
                                                }
                                                className="btn-danger"
                                            >
                                                비활성화
                                            </button>
                                        )}

                                    </div>
                                </td>
                            )}
                        </tr>
                    ))
                )}
                </tbody>

            </table>
        </div>
    );
}