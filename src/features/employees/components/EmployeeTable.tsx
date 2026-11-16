import type { Employee } from "../types";

/**
 * 사원 목록 컴포넌트 Props
 *
 * @property employees - 사원 목록
 * @property loading - 목록 조회 중 여부
 * @property onEdit - 수정할 사원 정보 전달
 * @property onDelete - 삭제할 사원 정보 전달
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
 * 사번, 사원명, 부서명, 이메일, 연락처,
 * 입사일, 재직 상태를 표시합니다.
 *
 * * @property employees - 사원 목록
 *  * @property loading - 목록 조회 중 여부
 *  * @property onEdit - 수정 버튼 클릭 시 선택한 사원 정보를 전달하는 함수
 * * @property onDelete - 삭제 버튼 클릭 시 선택한 사원 정보를 전달하는 함수
 */
export default function EmployeeTable({
                                          employees,
                                          loading,
                                          onEdit,
                                          onDelete,
                                      }: EmployeeTableProps) {

    return (
        <div className="w-full overflow-x-auto rounded-lg border border-slate-200 bg-white">

            <table className="w-full min-w-[1000px] text-sm">

                {/* 테이블 헤더 */}
                <thead className="bg-slate-100 text-slate-700">
                <tr>
                    <th className="px-4 py-3 text-left">사번</th>
                    <th className="px-4 py-3 text-left">사원명</th>
                    <th className="px-4 py-3 text-left">부서명</th>
                    <th className="px-4 py-3 text-left">이메일</th>
                    <th className="px-4 py-3 text-left">연락처</th>
                    <th className="px-4 py-3 text-left">입사일</th>
                    <th className="px-4 py-3 text-left">재직 상태</th>
                </tr>
                </thead>

                {/* 테이블 본문 */}
                <tbody>
                {loading ? (
                    <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                            조회 중입니다.
                        </td>
                    </tr>
                ) : employees.length === 0 ? (
                    <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                            조회된 사원이 없습니다.
                        </td>
                    </tr>
                ) : (
                    employees.map((employee) => (
                        <tr
                            key={employee.employee_id}
                            className="border-t border-slate-200 hover:bg-slate-50"
                        >
                            <td className="px-4 py-3">
                                {employee.employee_number}
                            </td>

                            <td className="px-4 py-3">
                                {employee.employee_name}
                            </td>

                            <td className="px-4 py-3">
                                {employee.departments?.department_name ?? "-"}
                            </td>

                            <td className="px-4 py-3">
                                {employee.email ?? "-"}
                            </td>

                            <td className="px-4 py-3">
                                {employee.mobile_phone ?? "-"}
                            </td>

                            <td className="px-4 py-3">
                                {new Date(employee.hire_date).toLocaleDateString("ko-KR")}
                            </td>

                            <td className="px-4 py-3">
                                {employee.employment_status}
                            </td>

                            <td className="px-4 py-3 text-center">
                                <div className="flex justify-center gap-2">

                                    {/* 수정 버튼 */}
                                    <button
                                        type="button"
                                        onClick={() => onEdit(employee)}
                                        className="rounded-lg border border-blue-300 px-3 py-1 text-sm text-blue-600 hover:bg-blue-50"
                                    >
                                        수정
                                    </button>

                                    {/* 삭제 버튼 */}
                                    <button
                                        type="button"
                                        onClick={() => onDelete(employee)}
                                        className="rounded-lg border border-red-300 px-3 py-1 text-sm text-red-600 hover:bg-red-50"
                                    >
                                        삭제
                                    </button>

                                </div>
                            </td>

                            <th className="px-4 py-3 text-center">
                                관리
                            </th>
                        </tr>
                    ))
                )}
                </tbody>
            </table>
        </div>
    );
}