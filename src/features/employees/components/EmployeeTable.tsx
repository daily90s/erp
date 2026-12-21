import {
    useCommonCodes,
} from "@/features/common-codes/CommonCodeProvider";
import Button from "@/components/common/Button";
import EmptyState from "@/components/common/EmptyState";
import LoadingState from "@/components/common/LoadingState";
import StatusBadge from "@/components/common/StatusBadge";

import type { Employee, EmployeeListItem } from "../types";

/**
 * 사원 목록 컴포넌트 Props
 */
interface EmployeeTableProps {
    employees: EmployeeListItem[];
    loading: boolean;
    canReadPersonal: boolean;
    canUpdate: boolean;
    canDelete: boolean;
    onEdit: (employee: Employee) => void;
    onDelete: (employee: Employee) => void;
}

/**
 * 사원 목록 테이블
 *
 * 기본 사원 정보를 표시하고,
 * 개인정보 조회 권한에 따라 개인정보 컬럼을 표시합니다.
 *
 * 수정 및 삭제 권한에 따라 관리 버튼을 제어합니다.
 */
export default function EmployeeTable({
                                          employees,
                                          loading,
                                          canReadPersonal,
                                          canUpdate,
                                          canDelete,
                                          onEdit,
                                          onDelete,
                                      }: EmployeeTableProps) {

    // 공통코드에 등록된 화면 표시 명칭 조회
    const { label } = useCommonCodes();

    // 수정 또는 삭제 권한 보유 시 관리 컬럼 표시
    const canManage = canUpdate || canDelete;

    /**
     * 권한에 따른 테이블 전체 컬럼 수 계산
     *
     * 기본 정보: 6개 (가입 상태 포함)
     * 전체 조회 전용: 4개 (로그인 ID 포함)
     * 관리: 1개
     */
    const columnCount =
        6 +
        (canReadPersonal ? 4 : 0) +
        (canManage ? 1 : 0);

    return (
        <div className="table-container">

            <table className="data-table data-table-wide">

                {/* 테이블 헤더 */}
                <thead>
                <tr>
                    <th>사번</th>
                    {canReadPersonal && <th>로그인 ID</th>}
                    <th>사원명</th>

                    {/* 개인정보 조회 권한 */}
                    {canReadPersonal && (
                        <th>생년월일</th>
                    )}

                    <th>부서명</th>

                    {/* 개인정보 조회 권한 */}
                    {canReadPersonal && (
                        <>
                            <th>이메일</th>
                            <th>연락처</th>
                        </>
                    )}

                    <th>입사일</th>
                    <th>재직 상태</th>
                    <th>가입 상태</th>

                    {/* 수정 또는 삭제 권한 */}
                    {canManage && (
                        <th className="text-center">관리</th>
                    )}
                </tr>
                </thead>

                {/* 테이블 본문 */}
                <tbody>
                {loading ? (
                    <tr>
                        <td
                            colSpan={columnCount}
                            className="text-center"
                        >
                            <LoadingState message="조회 중입니다." />
                        </td>
                    </tr>
                ) : employees.length === 0 ? (
                    <tr>
                        <td
                            colSpan={columnCount}
                            className="text-center"
                        >
                            <EmptyState message="조회된 사원이 없습니다." />
                        </td>
                    </tr>
                ) : (
                    employees.map((employee) => (
                        <tr key={employee.employee_id}>

                            {/* 사번 */}
                            <td>{employee.employee_number}</td>

                            {/* 로그인 ID (전체 조회 권한) */}
                            {canReadPersonal && (
                                <td>{employee.login_id ?? "-"}</td>
                            )}

                            {/* 사원명 */}
                            <td>{employee.employee_name}</td>

                            {/* 생년월일 */}
                            {canReadPersonal && (
                                <td>
                                    {employee.birth_date
                                        ? new Date(
                                            `${employee.birth_date.slice(0, 10)}T00:00:00Z`
                                        ).toLocaleDateString("ko-KR", {
                                            timeZone: "UTC",
                                        })
                                        : "-"}
                                </td>
                            )}

                            {/* 소속 부서 */}
                            <td>
                                {employee.departments?.department_name ?? "-"}
                            </td>

                            {/* 이메일 및 연락처 */}
                            {canReadPersonal && (
                                <>
                                    <td>{employee.email ?? "-"}</td>

                                    <td>{employee.mobile_phone ?? "-"}</td>
                                </>
                            )}

                            {/* 입사일 */}
                            <td>
                                {new Date(
                                    `${employee.hire_date.slice(0, 10)}T00:00:00Z`
                                ).toLocaleDateString("ko-KR", {
                                    timeZone: "UTC",
                                })}
                            </td>

                            {/* 재직 상태 */}
                            <td>{label("EMPLOYMENT_STATUS", employee.employment_status)}</td>

                            {/* 가입 상태는 재직 상태 및 계정 활성 상태와 구분합니다. */}
                            <td>
                                <StatusBadge tone={employee.registered_yn === "Y" ? "success" : "neutral"}>
                                    {employee.registered_yn === "Y"
                                        ? "가입 완료"
                                        : employee.registered_yn === "N" ? "미가입" : "-"}
                                </StatusBadge>
                            </td>

                            {/* 관리 버튼 */}
                            {canManage && (
                                <td className="text-center">
                                    <div className="table-actions">

                                        {/* 수정 권한 보유 시 표시 */}
                                        {canUpdate && (
                                            <Button
                                                type="button"
                                                onClick={() => onEdit(employee)}
                                                variant="edit"
                                            >
                                                수정
                                            </Button>
                                        )}

                                        {/* 삭제 권한 보유 시 표시 */}
                                        {canDelete && (
                                            <Button
                                                type="button"
                                                onClick={() => onDelete(employee)}
                                                variant="danger"
                                            >
                                                삭제
                                            </Button>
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
