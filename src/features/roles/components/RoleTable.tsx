"use client";

import type { Role } from "../types";

/**
 * 권한 목록 컴포넌트 Props
 */
interface RoleTableProps {
    roles: Role[];
    selectedRoleId: number | null;
    onSelect: (role: Role) => void;
}

/**
 * 권한 목록 테이블
 *
 * - 권한 코드 및 권한명 표시
 * - 시스템 권한 및 업무 권한 구분
 * - 활성 및 비활성 상태 표시
 * - 권한 행 선택
 */
export default function RoleTable({
                                      roles,
                                      selectedRoleId,
                                      onSelect,
                                  }: RoleTableProps) {

    return (
        <div className="table-container">
            <table className="data-table">

                {/* 테이블 헤더 */}
                <thead>
                <tr>
                    <th>권한 코드</th>
                    <th>권한명</th>
                    <th className="text-center">유형</th>
                    <th className="text-center">상태</th>
                </tr>
                </thead>

                {/* 테이블 본문 */}
                <tbody>
                {roles.length === 0 ? (
                    <tr>
                        <td
                            colSpan={4}
                            className="table-empty"
                        >
                            조회된 권한이 없습니다.
                        </td>
                    </tr>
                ) : (
                    roles.map((role) => {

                        const isSelected =
                            selectedRoleId === role.role_id;

                        const isActive =
                            role.use_yn === "Y";

                        return (
                            <tr
                                key={role.role_id}
                                tabIndex={0}
                                aria-selected={isSelected}
                                onClick={() => onSelect(role)}
                                onKeyDown={(e) => {
                                    if (
                                        e.key === "Enter" ||
                                        e.key === " "
                                    ) {
                                        e.preventDefault();
                                        onSelect(role);
                                    }
                                }}
                                className={
                                    isSelected
                                        ? "cursor-pointer bg-blue-50"
                                        : "cursor-pointer hover:bg-gray-50"
                                }
                            >

                                {/* 권한 코드 */}
                                <td>
                                    {role.role_code}
                                </td>

                                {/* 권한명 */}
                                <td>
                                    {role.role_name}
                                </td>

                                {/* 권한 유형 */}
                                <td className="text-center">
                                        <span
                                            className={
                                                role.is_system
                                                    ? "inline-flex whitespace-nowrap rounded px-2 py-1 text-xs font-medium bg-indigo-50 text-indigo-700"
                                                    : "inline-flex whitespace-nowrap rounded px-2 py-1 text-xs font-medium bg-gray-100 text-gray-700"
                                            }
                                        >
                                            {role.is_system
                                                ? "시스템"
                                                : "업무"}
                                        </span>
                                </td>

                                {/* 권한 사용 상태 */}
                                <td className="text-center">
                                        <span
                                            className={
                                                isActive
                                                    ? "inline-flex whitespace-nowrap rounded px-2 py-1 text-xs font-medium bg-green-50 text-green-700"
                                                    : "inline-flex whitespace-nowrap rounded px-2 py-1 text-xs font-medium bg-red-50 text-red-700"
                                            }
                                        >
                                            {isActive
                                                ? "활성"
                                                : "비활성"}
                                        </span>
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