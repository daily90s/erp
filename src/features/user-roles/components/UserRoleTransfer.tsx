import {
    Search,
    ChevronRight,
    ChevronLeft,
} from "lucide-react";

import type { UserRole } from "../types";

/**
 * 권한 설정 컴포넌트 Props
 */
interface UserRoleTransferProps {
    hasSelectedUser: boolean;
    loading: boolean;
    saving: boolean;

    availableRoles: UserRole[];
    assignedRoles: UserRole[];
    searchKeyword: string;

    // ADMIN 대상은 조회만 허용하고 기존 관리 버튼은 비활성화합니다.
    readOnlyTarget: boolean;
    canAssign: boolean;
    canRemove: boolean;
    isDirty: boolean;

    selectedAvailableRoleIds: number[];
    selectedAssignedRoleIds: number[];

    canMoveToAssigned: (role: UserRole) => boolean;
    canMoveToAvailable: (role: UserRole) => boolean;

    onSearch: (keyword: string) => void;
    onSelectAvailable: (roleId: number) => void;
    onSelectAssigned: (roleId: number) => void;
    onAssign: () => void;
    onRemove: () => void;

    onReset: () => void;
    onSave: () => Promise<boolean>;
}

/**
 * 사용자 권한 설정 컴포넌트
 *
 * - 부여 가능 권한 목록
 * - 보유 권한 목록
 * - 공통 권한명 검색
 * - 체크박스 다중 선택
 * - 권한 부여 및 해제
 */
export default function UserRoleTransfer({
                                             hasSelectedUser,
                                             loading,
                                             saving,
                                             availableRoles,
                                             assignedRoles,
                                             searchKeyword,
                                             readOnlyTarget,
                                             canAssign,
                                             canRemove,
                                             isDirty,
                                             selectedAvailableRoleIds,
                                             selectedAssignedRoleIds,
                                             canMoveToAssigned,
                                             canMoveToAvailable,
                                             onSearch,
                                             onSelectAvailable,
                                             onSelectAssigned,
                                             onAssign,
                                             onRemove,
                                             onReset,
                                             onSave,
                                         }: UserRoleTransferProps) {

    // 권한 검색어 정규화
    const keyword = searchKeyword.trim().toLowerCase();

    // 부여 가능 권한 검색
    const filteredAvailableRoles = availableRoles.filter(
        (role) =>
            role.role_name.toLowerCase().includes(keyword)
    );

    // 보유 권한 검색
    const filteredAssignedRoles = assignedRoles.filter(
        (role) =>
            role.role_name.toLowerCase().includes(keyword)
    );

    return (
        <section className="flex min-h-0 min-w-0 flex-1 flex-col rounded-lg border border-slate-300 bg-white p-5">

            {/* 권한 설정 제목 */}
            <h2 className="shrink-0 text-lg font-semibold">
                권한 설정
            </h2>

            {/* 공통 권한 검색 영역 */}
            <div className="relative mt-4 shrink-0">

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
                    disabled={!hasSelectedUser || loading}
                    placeholder="권한명 검색"
                    aria-label="권한명 검색"
                    className="w-full rounded-md border border-slate-300 py-2 pl-10 pr-3 text-sm outline-none focus:border-blue-500 disabled:bg-slate-50"
                />

            </div>

            {/* 권한 목록 및 이동 버튼 영역 */}
            <div className="mt-5 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] gap-5">

                {/* 부여 가능 권한 */}
                <div className="flex min-h-0 min-w-0 flex-col">

                    <h3 className="mb-2 shrink-0 font-semibold">
                        부여 가능 권한 ({availableRoles.length}개)
                    </h3>

                    <div className="min-h-0 flex-1 overflow-auto rounded-md border border-slate-300">

                        {!hasSelectedUser ? (

                            <div className="px-4 py-8 text-center text-sm text-slate-500">
                                사용자를 선택해 주세요.
                            </div>

                        ) : loading ? (

                            <div className="px-4 py-8 text-center text-sm text-slate-500">
                                권한 조회 중입니다.
                            </div>

                        ) : filteredAvailableRoles.length === 0 ? (

                            <div className="px-4 py-8 text-center text-sm text-slate-500">
                                조회된 권한이 없습니다.
                            </div>

                        ) : (

                            filteredAvailableRoles.map((role) => (
                                <div
                                    key={role.role_id}
                                    className="flex items-center gap-3 border-b border-slate-200 px-4 py-4 text-sm"
                                >

                                    {/* 부여 가능 권한 선택 */}
                                    <input
                                        type="checkbox"
                                        checked={selectedAvailableRoleIds.includes(
                                            role.role_id
                                        )}
                                        disabled={readOnlyTarget || !canMoveToAssigned(role)}
                                        onChange={() =>
                                            onSelectAvailable(role.role_id)
                                        }
                                        aria-label={role.role_name}
                                        className="h-4 w-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                                    />

                                    <span className="min-w-0 break-words">
                                        {role.role_name}
                                    </span>

                                </div>
                            ))

                        )}

                    </div>

                    {/* 부여 가능 권한 건수 */}
                    <div className="mt-2 shrink-0 text-sm text-slate-600">
                        총 {availableRoles.length}개
                    </div>

                </div>

                {/* 권한 이동 버튼 영역 */}
                <div className="flex flex-col items-center justify-center gap-2">

                    {/* 권한 부여 버튼 */}
                    {(canAssign || (canRemove && isDirty)) && (
                        <button
                            type="button"
                            onClick={onAssign}
                            disabled={
                                readOnlyTarget ||
                                !hasSelectedUser ||
                                loading ||
                                !availableRoles.some(
                                    (role) =>
                                        selectedAvailableRoleIds.includes(
                                            role.role_id
                                        ) &&
                                        canMoveToAssigned(role)
                                )
                            }
                            title="선택 권한 부여"
                            aria-label="선택 권한 부여"
                            className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            <ChevronRight size={20} />
                        </button>
                    )}

                    {/* 권한 해제 버튼 */}
                    {(canRemove || (canAssign && isDirty)) && (
                        <button
                            type="button"
                            onClick={onRemove}
                            disabled={
                                readOnlyTarget ||
                                !hasSelectedUser ||
                                loading ||
                                !assignedRoles.some(
                                    (role) =>
                                        selectedAssignedRoleIds.includes(
                                            role.role_id
                                        ) &&
                                        canMoveToAvailable(role)
                                )
                            }
                            title="선택 권한 해제"
                            aria-label="선택 권한 해제"
                            className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            <ChevronLeft size={20} />
                        </button>
                    )}

                </div>

                {/* 보유 권한 */}
                <div className="flex min-h-0 min-w-0 flex-col">

                    <h3 className="mb-2 shrink-0 font-semibold">
                        보유 권한 ({assignedRoles.length}개)
                    </h3>

                    <div className="min-h-0 flex-1 overflow-auto rounded-md border border-slate-300">

                        {!hasSelectedUser ? (

                            <div className="px-4 py-8 text-center text-sm text-slate-500">
                                사용자를 선택해 주세요.
                            </div>

                        ) : loading ? (

                            <div className="px-4 py-8 text-center text-sm text-slate-500">
                                권한 조회 중입니다.
                            </div>

                        ) : filteredAssignedRoles.length === 0 ? (

                            <div className="px-4 py-8 text-center text-sm text-slate-500">
                                조회된 권한이 없습니다.
                            </div>

                        ) : (

                            filteredAssignedRoles.map((role) => (
                                <div
                                    key={role.role_id}
                                    className="flex items-center gap-3 border-b border-slate-200 px-4 py-4 text-sm"
                                >

                                    {/* 보유 권한 선택 */}
                                    <input
                                        type="checkbox"
                                        checked={selectedAssignedRoleIds.includes(
                                            role.role_id
                                        )}
                                        disabled={readOnlyTarget || !canMoveToAvailable(role)}
                                        onChange={() =>
                                            onSelectAssigned(role.role_id)
                                        }
                                        aria-label={role.role_name}
                                        className="h-4 w-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                                    />

                                    <span className="min-w-0 flex-1 break-words">
                                        {role.role_name}
                                    </span>

                                    {/* 비활성 권한 표시 */}
                                    {role.use_yn !== "Y" && (
                                        <span className="shrink-0 text-xs text-slate-500">
                                            비활성
                                        </span>
                                    )}

                                </div>
                            ))

                        )}

                    </div>

                    {/* 보유 권한 건수 */}
                    <div className="mt-2 shrink-0 text-sm text-slate-600">
                        총 {assignedRoles.length}개
                    </div>

                </div>

            </div>

            {/* 초기화 및 저장 버튼 영역 */}
            <div className="mt-6 flex shrink-0 justify-end gap-3">

                {(canAssign || canRemove) && (
                    <>

                        {/* 초기화 버튼 */}
                        <button
                            type="button"
                            onClick={onReset}
                            disabled={
                                readOnlyTarget ||
                                !hasSelectedUser ||
                                loading ||
                                saving ||
                                !isDirty
                            }
                            className="rounded-md border border-slate-300 bg-white px-5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            초기화
                        </button>

                        {/* 저장 버튼 */}
                        <button
                            type="button"
                            onClick={() => void onSave()}
                            disabled={
                                readOnlyTarget ||
                                !hasSelectedUser ||
                                loading ||
                                saving ||
                                !isDirty
                            }
                            className="rounded-md bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            {saving ? "저장 중..." : "저장"}
                        </button>

                    </>
                )}

            </div>

        </section>
    );
}