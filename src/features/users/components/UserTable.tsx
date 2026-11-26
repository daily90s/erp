"use client";

import type { User } from "../types";

/**
 * 사용자 목록 컴포넌트 Props
 */
interface UserTableProps {
    users: User[];
    loading: boolean;
    canEdit: boolean;
    onEdit: (user: User) => void;
    onDeactivate: (user: User) => void;
}

/**
 * 사용자 목록 컴포넌트
 *
 * 사용자 계정 및 소속 사원 정보를 표시합니다.
 * ADMIN 권한이 있는 경우에만 관리 기능을 표시합니다.
 */
export default function UserTable({
                                      users,
                                      loading,
                                      canEdit,
                                      onEdit,
                                      onDeactivate,
                                  }: UserTableProps) {

    // 관리 권한에 따라 테이블 컬럼 수 결정
    const columnCount = canEdit ? 7 : 6;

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

                    {/* 관리자에게만 관리 컬럼 표시 */}
                    {canEdit && (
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

                            {/* 관리자에게만 관리 버튼 표시 */}
                            {canEdit && (
                                <td className="text-center">
                                    <div className="table-actions">

                                        {/* 수정 버튼 */}
                                        <button
                                            type="button"
                                            onClick={() => onEdit(user)}
                                            className="btn-edit"
                                        >
                                            수정
                                        </button>

                                        {/* 활성 계정만 비활성화 가능 */}
                                        {user.is_active && (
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