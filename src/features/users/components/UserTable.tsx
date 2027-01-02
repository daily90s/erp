"use client";

import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import LoadingState from "@/components/common/LoadingState";
import StatusBadge from "@/components/common/StatusBadge";

import {
    getUserRegistrationStatus,
    type User,
    type UserManagementRow,
} from "../types";

/**
 * 사용자 목록 컴포넌트 Props
 */
interface UserTableProps {
    users: UserManagementRow[];
    loading: boolean;
    canUpdate: boolean;
    canManageRoles: boolean;
    isAdmin: boolean;
    currentUserId: number | null;
    onEdit: (user: User) => void;
    onDeactivate: (user: User) => void;
    onManageRoles: (user: User) => void;
}

/**
 * 사용자 권한 표시 컴포넌트
 *
 * - 기본 USER 권한 표시 제외
 * - ADMIN 권한 최우선 표시
 * - 최초 부여된 권한을 대표 권한으로 표시
 * - 추가 권한은 +N으로 표시
 * - 추가 권한에 대한 툴팁 제공
 *
 * @param user - 권한을 표시할 사용자
 */
function UserRoleDisplay({ user }: { user: User }) {

    // 기본 USER 권한을 제외한 직접 부여 권한
    const roles = user.user_roles.filter(
        (item) => item.roles.role_code !== "USER"
    );

    // 별도로 부여된 권한이 없는 경우
    if (roles.length === 0) {
        return (
            <span className="text-slate-400">
                -
            </span>
        );
    }

    // ADMIN 권한을 대표 권한으로 우선 지정
    // ADMIN이 없으면 최초 부여된 권한 사용
    const primaryRole =
        roles.find(
            (item) => item.roles.role_code === "ADMIN"
        ) ?? roles[0];

    // 대표 권한을 제외한 추가 권한
    const additionalRoles = roles.filter(
        (item) =>
            item.roles.role_id !== primaryRole.roles.role_id
    );

    return (
        <div className="flex items-center gap-2">

            {/* 대표 권한 */}
            <span className="font-medium">
                {primaryRole.roles.role_name}
            </span>

            {/* 추가 권한 표시 */}
            {additionalRoles.length > 0 && (
                <div
                    className="group relative inline-flex"
                    tabIndex={0}
                    aria-label={`추가 권한 ${additionalRoles.length}개`}
                >

                    {/* 추가 권한 수 */}
                    <span className="cursor-default rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-600">
                        +{additionalRoles.length}
                    </span>

                    {/* 추가 권한 툴팁 */}
                    <div
                        role="tooltip"
                        className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-2 w-max min-w-36 max-w-64 -translate-x-1/2 rounded-lg bg-slate-800 p-3 text-white opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-focus:visible group-focus:opacity-100"
                    >

                        {/* 툴팁 제목 및 추가 권한 수 */}
                        <div className="flex items-center justify-between gap-4 border-b border-slate-600 pb-2">
                            <span className="text-xs font-semibold">
                                추가 권한
                            </span>

                            <span className="text-xs text-slate-300">
                                {additionalRoles.length}개
                            </span>
                        </div>

                        {/* 추가 권한 목록 */}
                        <div className="mt-2 flex flex-col gap-2">
                            {additionalRoles.map((item) => (
                                <div
                                    key={item.roles.role_id}
                                    className="flex items-center gap-2"
                                >
                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />

                                    <span className="whitespace-normal text-xs">
                                        {item.roles.role_name}
                                    </span>
                                </div>
                            ))}
                        </div>

                    </div>
                </div>
            )}
        </div>
    );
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
                                      canManageRoles,
                                      isAdmin,
                                      currentUserId,
                                      onEdit,
                                      onDeactivate,
                                      onManageRoles,
                                  }: UserTableProps) {

    // 사용자 수정 또는 권한 관리 가능 시 관리 컬럼 표시
    const showManagementColumn =
        canUpdate || canManageRoles;

    // 관리 컬럼 표시 여부에 따라 테이블 컬럼 수 결정
    const columnCount = showManagementColumn ? 9 : 8;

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

        // 서버의 ADMIN 보호 판정을 사용하며, 누락 시 변경을 차단합니다.
        if (!isAdmin && user.is_protected_admin !== false) {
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
                    <th>사원 번호</th>
                    <th>사번</th>
                    <th>사원명</th>
                    <th>로그인 아이디</th>
                    <th>소속부서</th>
                    <th>권한</th>
                    <th className="text-center">가입 상태</th>
                    <th className="text-center">계정 상태</th>

                    {/* 사용자 수정 또는 권한 관리 가능 시 관리 컬럼 표시 */}
                    {showManagementColumn && (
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
                            className="text-center"
                        >
                            <LoadingState message="사용자 목록을 불러오는 중입니다." />
                        </td>
                    </tr>
                ) : users.length === 0 ? (
                    <tr>
                        <td
                            colSpan={columnCount}
                            className="text-center"
                        >
                            <EmptyState message="조회된 사용자가 없습니다." />
                        </td>
                    </tr>
                ) : (
                    users.map((row) => {
                        const user = row.account;
                        const registrationStatus = getUserRegistrationStatus(row);

                        return (
                            <tr key={row.employee_id}>

                                {/* 사원 번호: 계정이 없는 사원도 동일하게 식별 */}
                                <td>{row.employee_id}</td>

                                <td>{row.employee_number}</td>
                                <td>{row.employee_name}</td>

                                {/* 미가입 사원은 로그인 아이디가 존재하지 않음 */}
                                <td className="font-medium">
                                    {user?.login_id ?? "-"}
                                </td>

                                <td>
                                    {row.departments?.department_name ?? "-"}
                                </td>

                                {/* 실제 생성된 계정에 부여된 권한만 표시 */}
                                <td>
                                    {user ? <UserRoleDisplay user={user} /> : "-"}
                                </td>

                                {/* 회원가입 여부와 계정 활성화 여부를 분리 */}
                                <td className="text-center">
                                    {registrationStatus === "REGISTERED" ? (
                                        <StatusBadge tone="success">가입</StatusBadge>
                                    ) : registrationStatus === "UNREGISTERED" ? (
                                        <StatusBadge tone="neutral">미가입</StatusBadge>
                                    ) : (
                                        <StatusBadge tone="neutral">확인 필요</StatusBadge>
                                    )}
                                </td>

                                <td className="text-center">
                                    {!user ? (
                                        "-"
                                    ) : user.is_active ? (
                                        <StatusBadge tone="success">활성</StatusBadge>
                                    ) : (
                                        <StatusBadge tone="neutral">비활성</StatusBadge>
                                    )}
                                </td>

                                {/* 계정이 존재하는 경우에만 기존 관리 기능 허용 */}
                                {showManagementColumn && (
                                    <td className="text-center">
                                        {user ? (
                                            <div className="table-actions">
                                                {canEditUser(user) && (
                                                    <Button
                                                        type="button"
                                                        onClick={() => onEdit(user)}
                                                        variant="edit"
                                                    >
                                                        수정
                                                    </Button>
                                                )}

                                                {canManageRoles && (
                                                    <Button
                                                        type="button"
                                                        onClick={() => onManageRoles(user)}
                                                        variant="edit"
                                                    >
                                                        권한 관리
                                                    </Button>
                                                )}

                                                {canDeactivateUser(user) && (
                                                    <Button
                                                        type="button"
                                                        onClick={() => onDeactivate(user)}
                                                        variant="danger"
                                                    >
                                                        비활성화
                                                    </Button>
                                                )}
                                            </div>
                                        ) : "-"}
                                    </td>
                                )}
                            </tr>
                        );
                    })
                )}
                </tbody>

            </table>
        </div>
    );
}
