import Button from "@/components/common/Button";

import type {
    CommonCodeGroup,
    CommonCodeItem,
} from "../types";

/**
 * 상세코드 목록 Props
 */
interface CommonCodeTableProps {

    // 선택된 그룹과 상세코드 목록
    group: CommonCodeGroup;

    // 상세코드 수정 및 삭제 권한
    canUpdate: boolean;
    canDelete: boolean;

    // 저장 중 관리 버튼 비활성화
    disabled: boolean;

    // 상세코드 수정 및 삭제 요청 전달
    onEdit: (code: CommonCodeItem) => void;
    onDelete: (code: CommonCodeItem) => void;
}

/**
 * 상세코드 관리 목록
 *
 * - 선택한 그룹의 상세코드 표시
 * - 사용자 권한에 따라 수정 및 삭제 버튼 제공
 * - 보호 그룹에 속한 상세코드는 삭제 버튼 미표시
 *
 * 서버에서도 별도로 저장 권한과 보호 정책을 검증합니다.
 */
export default function CommonCodeTable({
    group,
    canUpdate,
    canDelete,
    disabled,
    onEdit,
    onDelete,
}: CommonCodeTableProps) {

    return (
        <div className="table-container">
            <table className="data-table">

                {/* 상세코드 목록 헤더 */}
                <thead>
                    <tr>
                        <th>코드</th>
                        <th>명칭</th>
                        <th>정렬</th>
                        <th>사용 여부</th>
                        <th>비고</th>
                        <th>관리</th>
                    </tr>
                </thead>

                <tbody>
                    {group.codes.map(code => (
                        <tr key={code.code_id}>
                            <td>{code.code}</td>
                            <td>{code.code_name}</td>
                            <td>{code.sort_order}</td>
                            <td>{code.use_yn === "Y" ? "사용" : "미사용"}</td>
                            <td>{code.remark ?? "-"}</td>

                            {/* 관리 권한별 수정 및 삭제 버튼 */}
                            <td>
                                <div className="flex gap-2">
                                    {canUpdate && (
                                        <Button
                                            variant="edit"
                                            size="sm"
                                            disabled={disabled}
                                            onClick={() => onEdit(code)}
                                        >
                                            수정
                                        </Button>
                                    )}

                                    {canDelete && !group.protected && (
                                        <Button
                                            variant="danger"
                                            size="sm"
                                            disabled={disabled}
                                            onClick={() => onDelete(code)}
                                        >
                                            삭제
                                        </Button>
                                    )}
                                </div>
                            </td>
                        </tr>
                    ))}

                    {/* 상세코드 미등록 상태 */}
                    {!group.codes.length && (
                        <tr>
                            <td colSpan={6}>
                                등록된 상세코드가 없습니다.
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>
        </div>
    );
}
