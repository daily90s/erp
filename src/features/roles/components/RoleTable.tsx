import type { Role } from "../types";

/**
 * 권한 목록 컴포넌트 Props
 */
interface RoleTableProps {
    roles: Role[];
    onEdit: (role: Role) => void;
    onDelete: (role: Role) => void;
    canUpdate: boolean;
    canDelete: boolean;
}

/**
 * 권한 목록 테이블
 *
 * - 권한 목록 조회
 * - 상세 기능 권한에 따른 수정 및 삭제 버튼 제어
 * - 시스템 권한 삭제 방지
 */
export default function RoleTable({
                                      roles,
                                      onEdit,
                                      onDelete,
                                      canUpdate,
                                      canDelete,
                                  }: RoleTableProps) {

    // 수정 또는 삭제 권한 보유 시 관리 컬럼 표시
    const canManage = canUpdate || canDelete;

    // 관리 권한에 따른 테이블 컬럼 수 결정
    const columnCount = canManage ? 4 : 3;

    /**
     * 시스템 권한 여부 확인
     *
     * ADMIN 및 USER 권한은 삭제할 수 없습니다.
     *
     * @param role - 확인 대상 권한
     */
    function isSystemRole(role: Role): boolean {
        return (
            role.role_code === "ADMIN" ||
            role.role_code === "USER"
        );
    }

    return (
        <div className="table-container">
            <table className="data-table">

                {/* 테이블 헤더 */}
                <thead>
                <tr>
                    <th>권한 ID</th>
                    <th>권한 코드</th>
                    <th>권한명</th>

                    {/* 수정 또는 삭제 권한 보유 시 표시 */}
                    {canManage && (
                        <th className="text-center">관리</th>
                    )}
                </tr>
                </thead>

                {/* 테이블 본문 */}
                <tbody>
                {roles.length === 0 ? (
                    <tr>
                        <td
                            colSpan={columnCount}
                            className="table-empty"
                        >
                            조회된 권한이 없습니다.
                        </td>
                    </tr>
                ) : (
                    roles.map((role) => (
                        <tr key={role.role_id}>

                            {/* 권한 ID */}
                            <td>{role.role_id}</td>

                            {/* 권한 코드 */}
                            <td>{role.role_code}</td>

                            {/* 권한명 */}
                            <td>{role.role_name}</td>

                            {/* 권한 관리 버튼 */}
                            {canManage && (
                                <td className="text-center">
                                    <div className="table-actions">

                                        {/* 수정 권한 보유 시 표시 */}
                                        {canUpdate && (
                                            <button
                                                type="button"
                                                onClick={() => onEdit(role)}
                                                className="btn-edit"
                                            >
                                                수정
                                            </button>
                                        )}

                                        {/* 삭제 권한 및 시스템 권한 확인 */}
                                        {canDelete && !isSystemRole(role) && (
                                            <button
                                                type="button"
                                                onClick={() => onDelete(role)}
                                                className="btn-danger"
                                            >
                                                삭제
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