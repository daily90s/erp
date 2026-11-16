import type { Department } from "@/features/departments/types";

/**
 * 부서 목록 테이블에 전달할 데이터 타입
 */
interface DepartmentTableProps {
    departments: Department[];
    loading: boolean;

    // 수정 버튼 클릭 시 선택한 부서 정보를 부모에게 전달
    onEdit: (department: Department) => void;
}

/**
 * 부서 목록 테이블 컴포넌트
 *
 * 부모 컴포넌트(page.tsx)에서 전달받은 부서 목록을 출력합니다.
 *
 * @param departments - 조회된 부서 목록
 * @param loading - 부서 목록 조회 진행 여부
 * @param onEdit - 수정 버튼 클릭 시 선택한 부서를 전달하는 콜백 함수
 */
export default function DepartmentTable({
                                            departments,
                                            loading,
                                            onEdit,
                                        }: DepartmentTableProps) {
    return (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-sm">

                {/* 테이블 헤더 */}
                <thead className="bg-slate-100 text-slate-700">
                <tr>
                        <th className="px-5 py-4">부서 코드</th>
                        <th className="px-5 py-4">부서명</th>
                        <th className="px-5 py-4">사용 여부</th>
                        <th className="px-5 py-4">등록일</th>
                        <th className="px-5 py-4">수정일</th>
                        <th className="px-5 py-4">관리</th>
                </tr>
                </thead>

                {/* 테이블 데이터 */}
                <tbody>
                {loading ? (
                    <tr>
                        <td colSpan={4} className="p-6 text-center">
                            조회 중...
                        </td>
                    </tr>
                ) : departments.length === 0 ? (
                    <tr>
                        <td colSpan={4} className="p-6 text-center text-slate-500">
                            등록된 부서가 없습니다.
                        </td>
                    </tr>
                ) : (
                    departments.map((department) => (
                        <tr
                            key={department.department_id}
                            className="border-t border-slate-200"
                        >
                            <td className="px-5 py-4">
                                {department.department_code}
                            </td>

                            <td className="px-5 py-4">
                                {department.department_name}
                            </td>

                            {/* 부서 사용 여부 */}
                            <td className="px-5 py-4">
                                {department.use_yn === "Y" ? "사용" : "미사용"}
                            </td>

                            {/* 등록일 */}
                            <td className="px-5 py-4">
                                {department.create_dt
                                    ? new Date(department.create_dt).toLocaleDateString("ko-KR")
                                    : "-"}
                            </td>

                            {/* 수정일 */}
                            <td className="px-5 py-4">
                                {department.update_dt
                                    ? new Date(department.update_dt).toLocaleDateString("ko-KR")
                                    : "-"}
                            </td>

                            {/* 부서별 수정 버튼 */}
                            {/* 선택한 부서 정보를 page.tsx에 전달 */}
                            <td className="px-5 py-4">
                                <button
                                    type="button"
                                    onClick={() => onEdit(department)}
                                    className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100"
                                >
                                    수정
                                </button>
                            </td>
                        </tr>
                    ))
                )}
                </tbody>
            </table>
        </div>
    );
}