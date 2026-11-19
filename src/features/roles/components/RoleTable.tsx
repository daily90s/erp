import type { Role } from "../types";

interface RoleTableProps {
    roles: Role[];
    onEdit: (role: Role) => void;
    onDelete: (role: Role) => void;
}

/**
 * 권한 목록 테이블
 */
export default function RoleTable({
                                      roles,
                                      onEdit,
                                      onDelete,
                                  }: RoleTableProps) {
    return (
        <div className="table-container">
            <table className="data-table">
                <thead>
                <tr>
                    <th>권한 ID</th>
                    <th>권한 코드</th>
                    <th>권한명</th>
                    <th className="text-center">관리</th>
                </tr>
                </thead>

                <tbody>
                {roles.length === 0 ? (
                    <tr>
                        <td colSpan={4} className="table-empty">
                            조회된 권한이 없습니다.
                        </td>
                    </tr>
                ) : (
                    roles.map((role) => (
                        <tr key={role.role_id}>
                            <td>{role.role_id}</td>
                            <td>{role.role_code}</td>
                            <td>{role.role_name}</td>
                            <td className="text-center">
                                <div className="table-actions">
                                    <button
                                        type="button"
                                        onClick={() => onEdit(role)}
                                        className="btn-edit"
                                    >
                                        수정
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => onDelete(role)}
                                        className="btn-danger"
                                    >
                                        삭제
                                    </button>
                                </div>
                            </td>
                        </tr>
                    ))
                )}
                </tbody>
            </table>
        </div>
    );
}