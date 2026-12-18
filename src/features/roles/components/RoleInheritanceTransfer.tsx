"use client";

import Button from "@/components/common/Button";
import Checkbox from "@/components/common/Checkbox";

import type { RoleInheritance } from "../types";

/**
 * 권한 상속 설정 컴포넌트 Props
 */
interface RoleInheritanceTransferProps {
    // 선택 권한 및 조회 상태
    hasSelectedRole: boolean;
    isSystemRole: boolean;
    loading: boolean;
    saving: boolean;
    error: string;

    // 상속 설정 권한 및 변경 상태
    canUpdate: boolean;
    isDirty: boolean;

    // 상속 가능 권한 및 현재 상속 권한
    availableRoles: RoleInheritance[];
    inheritedRoles: RoleInheritance[];

    // 체크박스 선택 상태
    selectedAvailableRoleIds: number[];
    selectedInheritedRoleIds: number[];

    // 검색어
    keyword: string;

    // 이벤트 처리
    onKeywordChange: (keyword: string) => void;
    onToggleAvailableRole: (roleId: number) => void;
    onToggleInheritedRole: (roleId: number) => void;
    onAdd: () => void;
    onRemove: () => void;
    onReset: () => void;
    onSave: () => Promise<boolean>;
}

/**
 * 권한 상속 설정 컴포넌트
 *
 * - 상속 가능 권한 및 상속받는 권한 조회
 * - 권한 코드 및 권한명 검색
 * - 체크박스 다중 선택
 * - 상속 권한 추가 및 제거
 * - 변경사항 초기화 및 일괄 저장
 * - 상세 기능 권한에 따른 입력 제어
 */
export default function RoleInheritanceTransfer({
                                                    hasSelectedRole,
                                                    isSystemRole,
                                                    loading,
                                                    saving,
                                                    error,
                                                    canUpdate,
                                                    isDirty,
                                                    availableRoles,
                                                    inheritedRoles,
                                                    selectedAvailableRoleIds,
                                                    selectedInheritedRoleIds,
                                                    keyword,
                                                    onKeywordChange,
                                                    onToggleAvailableRole,
                                                    onToggleInheritedRole,
                                                    onAdd,
                                                    onRemove,
                                                    onReset,
                                                    onSave,
                                                }: RoleInheritanceTransferProps) {

    // 상속 설정 화면 표시 가능 여부
    const isReady =
        hasSelectedRole &&
        !isSystemRole &&
        !loading &&
        !error;

    // 상속 관계 변경 가능 여부
    const canManage =
        isReady &&
        canUpdate &&
        !saving;

    // 검색어 정규화
    const search = keyword.trim().toLowerCase();

    /**
     * 권한 코드 및 권한명 검색
     */
    function filterRoles(
        roles: RoleInheritance[]
    ): RoleInheritance[] {
        return roles.filter((role) =>
            role.role_code.toLowerCase().includes(search) ||
            role.role_name.toLowerCase().includes(search)
        );
    }

    // 검색 결과
    const filteredAvailableRoles =
        filterRoles(availableRoles);

    const filteredInheritedRoles =
        filterRoles(inheritedRoles);

    /**
     * 상속 권한 목록 출력
     */
    function renderRoleList(
        roles: RoleInheritance[],
        selectedRoleIds: number[],
        onToggle: (roleId: number) => void,
        emptyMessage: string
    ) {
        if (roles.length === 0) {
            return (
                <div className="flex flex-1 items-center justify-center p-4 text-sm text-gray-500">
                    {emptyMessage}
                </div>
            );
        }

        return (
            <div className="min-h-0 flex-1 overflow-auto">

                {roles.map((role) => {

                    const checked =
                        selectedRoleIds.includes(role.role_id);

                    return (
                        <label
                            key={role.role_id}
                            className={`flex items-center gap-3 border-b border-gray-100 px-3 py-3 last:border-b-0 ${
                                checked
                                    ? "bg-blue-50"
                                    : "hover:bg-gray-50"
                            } ${
                                canManage
                                    ? "cursor-pointer"
                                    : "cursor-default"
                            }`}
                        >

                            {/* 권한 선택 */}
                            <Checkbox

                                checked={checked}
                                disabled={!canManage}
                                onChange={() =>
                                    onToggle(role.role_id)
                                }
                                className="h-4 w-4 shrink-0"
                            />

                            {/* 권한 정보 */}
                            <div className="min-w-0 flex-1">

                                <div className="break-words text-sm font-medium text-gray-900">
                                    {role.role_name}
                                </div>

                                <div className="break-words text-xs text-gray-500">
                                    {role.role_code}
                                </div>

                            </div>

                            {/* 비활성 권한 표시 */}
                            {role.use_yn !== "Y" && (
                                <span className="shrink-0 rounded bg-gray-100 px-2 py-1 text-xs text-gray-600">
                                    비활성
                                </span>
                            )}

                        </label>
                    );
                })}

            </div>
        );
    }

    return (
        <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-gray-200 bg-white p-4">

            {/* 상속 설정 제목 */}
            <div className="mb-4 flex items-center justify-between gap-2">

                <h2 className="text-base font-semibold text-gray-900">
                    권한 상속 설정
                </h2>

                {/* 변경사항 표시 */}
                {isReady && isDirty && (
                    <span className="text-xs font-medium text-amber-600">
                        저장하지 않은 변경사항
                    </span>
                )}

            </div>

            {/* 권한 미선택 */}
            {!hasSelectedRole ? (

                <div className="flex flex-1 items-center justify-center text-sm text-gray-500">
                    권한을 선택해 주세요.
                </div>

            ) : loading ? (

                /* 상속 정보 조회 중 */
                <div className="flex flex-1 items-center justify-center text-sm text-gray-500">
                    상속 권한을 조회하고 있습니다...
                </div>

            ) : error ? (

                /* 조회 오류 */
                <div className="flex flex-1 items-center justify-center p-4 text-sm text-red-600">
                    {error}
                </div>

            ) : isSystemRole ? (

                /* 시스템 권한 보호 */
                <div className="flex flex-1 items-center justify-center text-sm text-gray-500">
                    시스템 권한은 상속 설정을 변경할 수 없습니다.
                </div>

            ) : (

                <>

                    {/* 상속 권한 검색 */}
                    <div className="mb-3">

                        <input
                            type="text"
                            value={keyword}
                            disabled={saving}
                            onChange={(e) =>
                                onKeywordChange(e.target.value)
                            }
                            placeholder="권한 코드 또는 권한명 검색"
                            aria-label="상속 권한 검색"
                            className="search-input w-full"
                        />

                    </div>

                    {/* 상속 권한 목록 영역 */}
                    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3">

                        {/* 상속 가능 권한 */}
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border border-gray-200">

                            <div className="flex items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-3">

                                <h3 className="text-sm font-semibold text-gray-800">
                                    상속 가능 권한
                                </h3>

                                <span className="text-xs text-gray-500">
                                    {filteredAvailableRoles.length}건
                                </span>

                            </div>

                            {renderRoleList(
                                filteredAvailableRoles,
                                selectedAvailableRoleIds,
                                onToggleAvailableRole,
                                "상속 가능한 권한이 없습니다."
                            )}

                        </div>

                        {/* 상속 추가 및 제거 버튼 */}
                        <div className="flex flex-col items-center justify-center gap-2">

                            {canUpdate && (
                                <>

                                    {/* 상속 추가 */}
                                    <button
                                        type="button"
                                        disabled={
                                            !canManage ||
                                            selectedAvailableRoleIds.length === 0
                                        }
                                        onClick={onAdd}
                                        aria-label="선택 권한 상속 추가"
                                        title="상속 추가"
                                        className="flex h-9 w-9 items-center justify-center rounded-md border border-gray-300 bg-white text-lg text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        &gt;
                                    </button>

                                    {/* 상속 제거 */}
                                    <button
                                        type="button"
                                        disabled={
                                            !canManage ||
                                            selectedInheritedRoleIds.length === 0
                                        }
                                        onClick={onRemove}
                                        aria-label="선택 권한 상속 제거"
                                        title="상속 제거"
                                        className="flex h-9 w-9 items-center justify-center rounded-md border border-gray-300 bg-white text-lg text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        &lt;
                                    </button>

                                </>
                            )}

                        </div>

                        {/* 상속받는 권한 */}
                        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border border-gray-200">

                            <div className="flex items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-3">

                                <h3 className="text-sm font-semibold text-gray-800">
                                    상속받는 권한
                                </h3>

                                <span className="text-xs text-gray-500">
                                    {filteredInheritedRoles.length}건
                                </span>

                            </div>

                            {renderRoleList(
                                filteredInheritedRoles,
                                selectedInheritedRoleIds,
                                onToggleInheritedRole,
                                "상속받는 권한이 없습니다."
                            )}

                        </div>

                    </div>

                    {/* 상속 설정 하단 영역 */}
                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-gray-200 pt-4">

                        <span className="text-xs text-gray-500">
                            상속받는 권한 {inheritedRoles.length}건
                        </span>

                        {/* 상속 설정 권한 보유 시 표시 */}
                        {canUpdate && (
                            <div className="flex items-center gap-2">

                                {/* 변경사항 초기화 */}
                                <Button
                                    type="button"
                                    disabled={
                                        !canManage ||
                                        !isDirty
                                    }
                                    onClick={onReset}
                                    variant="secondary" className="disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    초기화
                                </Button>

                                {/* 변경사항 저장 */}
                                <Button
                                    type="button"
                                    disabled={
                                        !canManage ||
                                        !isDirty
                                    }
                                    onClick={() => {
                                        void onSave();
                                    }}
                                    variant="primary" className="disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {saving
                                        ? "저장 중..."
                                        : "저장"}
                                </Button>

                            </div>
                        )}

                    </div>

                </>
            )}

        </div>
    );
}
