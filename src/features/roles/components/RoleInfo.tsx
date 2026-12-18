import Button from "@/components/common/Button";

import type { Role } from "../types";

/**
 * 권한 상세 정보 컴포넌트 Props
 */
interface RoleInfoProps {
    role: Role | null;
    loading: boolean;
    error: string;
    canUpdate: boolean;
    canDelete: boolean;
    onEdit: (role: Role) => void;
    onDelete: (role: Role) => void;
}

/**
 * 선택 권한 상세 정보
 *
 * - 권한 코드 및 권한명 표시
 * - 시스템 권한 및 업무 권한 구분
 * - 활성 및 비활성 상태 표시
 * - 권한 설명 표시
 */
export default function RoleInfo({
                                     role,
                                     loading,
                                     error,
                                     canUpdate,
                                     canDelete,
                                     onEdit,
                                     onDelete,
                                 }: RoleInfoProps) {

    return (
        <div className="rounded-lg border border-gray-200 bg-white p-4">

            {/* 상세 정보 제목 및 관리 버튼 */}
            <div className="mb-4 flex items-center justify-between gap-2">

                <h2 className="text-base font-semibold text-gray-900">
                    선택 권한 정보
                </h2>

                {/* 권한 관리 버튼 */}
                <div className="flex items-center gap-2">

                    {/* 정보 수정 및 상태 변경 버튼 */}
                    {role && !loading && !error && canUpdate && (
                        <Button
                            type="button"
                            variant="edit"
                            onClick={() => onEdit(role)}
                        >
                            정보 수정
                        </Button>
                    )}

                    {/* 권한 삭제 버튼 */}
                    {role &&
                        !loading &&
                        !error &&
                        canDelete &&
                        !role.is_system &&
                        !["ADMIN", "USER"].includes(role.role_code) && (
                            <Button
                                type="button"
                                variant="danger"
                                onClick={() => onDelete(role)}
                            >
                                권한 삭제
                            </Button>
                        )}

                </div>

            </div>

            {/* 상세 정보 조회 중 */}
            {loading ? (
                <p className="py-8 text-center text-sm text-gray-500">
                    조회 중입니다...
                </p>

            ) : error ? (

                /* 상세 정보 조회 오류 */
                <p
                    className="py-8 text-center text-sm text-red-600"
                    role="alert"
                >
                    {error}
                </p>

            ) : !role ? (

                /* 권한 미선택 */
                <p className="py-8 text-center text-sm text-gray-500">
                    권한을 선택해 주세요.
                </p>

            ) : (

                /* 선택 권한 상세 정보 */
                <div className="flex flex-col gap-4">

                    {/* 기본 권한 정보 */}
                    <div className="grid grid-cols-4 divide-x divide-gray-200">

                        {/* 권한 코드 */}
                        <div className="min-w-0 pr-4">
                            <p className="mb-2 text-sm text-gray-500">
                                권한 코드
                            </p>

                            <p className="break-all text-sm font-medium text-gray-900">
                                {role.role_code}
                            </p>
                        </div>

                        {/* 권한명 */}
                        <div className="min-w-0 px-4">
                            <p className="mb-2 text-sm text-gray-500">
                                권한명
                            </p>

                            <p className="break-words text-sm font-medium text-gray-900">
                                {role.role_name}
                            </p>
                        </div>

                        {/* 권한 유형 */}
                        <div className="px-4">
                            <p className="mb-2 text-sm text-gray-500">
                                권한 유형
                            </p>

                            <span
                                className={
                                    role.is_system
                                        ? "inline-flex rounded bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700"
                                        : "inline-flex rounded bg-gray-100 px-2 py-1 text-xs font-medium text-gray-700"
                                }
                            >
                                {role.is_system
                                    ? "시스템 권한"
                                    : "업무 권한"}
                            </span>
                        </div>

                        {/* 사용 상태 */}
                        <div className="pl-4">
                            <p className="mb-2 text-sm text-gray-500">
                                사용 상태
                            </p>

                            <span
                                className={
                                    role.use_yn === "Y"
                                        ? "inline-flex rounded bg-green-50 px-2 py-1 text-xs font-medium text-green-700"
                                        : "inline-flex rounded bg-red-50 px-2 py-1 text-xs font-medium text-red-700"
                                }
                            >
                                {role.use_yn === "Y"
                                    ? "활성"
                                    : "비활성"}
                            </span>
                        </div>

                    </div>

                    {/* 권한 설명 */}
                    <div className="border-t border-gray-200 pt-4">

                        <p className="mb-2 text-sm text-gray-500">
                            권한 설명
                        </p>

                        <p className="whitespace-pre-wrap break-words text-sm text-gray-900">
                            {role.role_description?.trim()
                                || "등록된 설명이 없습니다."}
                        </p>

                    </div>

                </div>
            )}

        </div>
    );
}
