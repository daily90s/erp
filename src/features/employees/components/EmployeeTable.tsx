import type { Employee } from "../types";

/**
 * 사원 목록 컴포넌트 Props
 */
interface EmployeeTableProps {
    employees: Employee[];
    loading: boolean;
    onEdit: (employee: Employee) => void;
    onDelete: (employee: Employee) => void;
}

/**
 * 사원 목록 테이블
 *
 * 사번, 사원명, 생년월일, 부서명, 이메일, 연락처,
 * 입사일, 재직 상태를 표시합니다.
 */
export default function EmployeeTable({
                                          employees,
                                          loading,
                                          onEdit,
                                          onDelete,
                                      }: EmployeeTableProps) {

    return (
        <div className="table-container">

            <table className="data-table data-table-wide">

                {/* 테이블 헤더 */}
                <thead>
                <tr>
                    <th>사번</th>
                    <th>사원명</th>
                    <th>생년월일</th>
                    <th>부서명</th>
                    <th>이메일</th>
                    <th>연락처</th>
                    <th>입사일</th>
                    <th>재직 상태</th>
                    <th className="text-center">관리</th>
                </tr>
                </thead>

                {/* 테이블 본문 */}
                <tbody>
                {loading ? (
                    <tr>
                        <td colSpan={9} className="table-empty">
                            조회 중입니다.
                        </td>
                    </tr>
                ) : employees.length === 0 ? (
                    <tr>
                        <td colSpan={9} className="table-empty">
                            조회된 사원이 없습니다.
                        </td>
                    </tr>
                ) : (
                    employees.map((employee) => (
                        <tr key={employee.employee_id}>
                            <td>{employee.employee_number}</td>

                            <td>{employee.employee_name}</td>

                            {/* 생년월일 */}
                            <td>
                                {employee.birth_date
                                    ? new Date(`${employee.birth_date.slice(0, 10)}T00:00:00`).toLocaleDateString("ko-KR")
                                    : "-"}
                            </td>

                            <td>
                                {employee.departments?.department_name ?? "-"}
                            </td>

                            <td>{employee.email ?? "-"}</td>

                            <td>{employee.mobile_phone ?? "-"}</td>

                            <td>
                                {new Date(employee.hire_date).toLocaleDateString("ko-KR")}
                            </td>

                            <td>{employee.employment_status}</td>

                            <td className="text-center">
                                <div className="table-actions">

                                    {/* 수정 버튼 */}
                                    <button
                                        type="button"
                                        onClick={() => onEdit(employee)}
                                        className="btn-edit"
                                    >
                                        수정
                                    </button>

                                    {/* 삭제 버튼 */}
                                    <button
                                        type="button"
                                        onClick={() => onDelete(employee)}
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