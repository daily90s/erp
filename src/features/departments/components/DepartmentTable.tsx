import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import LoadingState from "@/components/common/LoadingState";
import StatusBadge from "@/components/common/StatusBadge";

import type { Department } from "@/features/departments/types";

/**
 * 부서 목록 테이블에 전달할 데이터 타입
 */
interface DepartmentTableProps {
    isAdmin?: boolean;
    departments: Department[];
    loading: boolean;

    // 수정 버튼 표시 권한
    canEdit: boolean;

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
 * @param canEdit - 수정 버튼 표시 권한
 * @param onEdit - 수정 버튼 클릭 시 선택한 부서를 전달하는 콜백 함수
 */
export default function DepartmentTable({
                                            isAdmin = false,
                                            departments,
                                            loading,
                                            canEdit,
                                            onEdit,
                                        }: DepartmentTableProps) {

    // 관리 권한이 있는 경우에만 관리 열 표시
    const columnCount = (canEdit ? 6 : 5) + (isAdmin ? 1 : 0);

    return (
        <div className="table-container">
            <table className="data-table">

                {/* 테이블 헤더 */}
                <thead>
                <tr>
                    <th>부서 코드</th>
                    <th>부서명</th>
                    <th>사용 여부</th>
                    {isAdmin && <th>시스템 관리</th>}
                    <th>등록일</th>
                    <th>수정일</th>
                    {canEdit && (
                        <th className="text-center">관리</th>
                    )}
                </tr>
                </thead>

                {/* 테이블 데이터 */}
                <tbody>
                {loading ? (
                    <tr>
                        <td colSpan={columnCount} className="text-center">
                            <LoadingState message="조회 중..." />
                        </td>
                    </tr>
                ) : departments.length === 0 ? (
                    <tr>
                        <td colSpan={columnCount} className="text-center">
                            <EmptyState message="등록된 부서가 없습니다." />
                        </td>
                    </tr>
                ) : (
                    departments.map((department) => (
                        <tr key={department.department_id}>

                            <td>{department.department_code}</td>

                            <td>{department.department_name}</td>

                            {/* 부서 사용 여부 */}
                            <td>
                                <StatusBadge tone={department.use_yn === "Y" ? "success" : "neutral"}>
                                    {department.use_yn === "Y" ? "사용" : "미사용"}
                                </StatusBadge>
                            </td>

                            {isAdmin && <td>{department.is_system_mgr === undefined ? "-" : department.is_system_mgr ? "허용" : "미허용"}</td>}

                            {/* 등록일 */}
                            <td>
                                {department.update_dt
                                    ? new Date(
                                        department.update_dt
                                    ).toLocaleDateString("ko-KR", {
                                        timeZone: "Asia/Seoul",
                                    })
                                    : "-"}
                            </td>

                            {/* 수정일 */}
                            <td>
                                {department.update_dt
                                    ? new Date(
                                        department.update_dt
                                    ).toLocaleDateString("ko-KR")
                                    : "-"}
                            </td>

                            {/* 부서별 수정 버튼 */}
                            {canEdit && (
                                <td className="text-center">
                                    <div className="table-actions">
                                        <Button
                                            type="button"
                                            onClick={() => onEdit(department)}
                                            variant="edit"
                                        >
                                            수정
                                        </Button>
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
