import Button from "@/components/common/Button";

import type {
    CommonCodeGroup,
} from "../types";

/**
 * 코드 그룹 선택 목록 Props
 */
interface CodeGroupListProps {
    groups: CommonCodeGroup[];
    selectedId?: number;
    onSelect: (id: number) => void;
}

/**
 * 코드 그룹 선택 영역
 *
 * - 선택된 그룹 강조
 * - 내장 보호 그룹 및 사용자 정의 그룹 상태 표시
 * - 그룹 선택 시 상위 화면에 해당 식별값 전달
 */
export default function CodeGroupList({
    groups,
    selectedId,
    onSelect,
}: CodeGroupListProps) {

    return (
        <div className="space-y-2">

            {/* 코드 그룹 목록 */}
            {groups.map(group => (
                <Button
                    key={group.code_group_id}
                    variant={
                        selectedId === group.code_group_id
                            ? "primary"
                            : "secondary"
                    }
                    className="w-full justify-between text-left"
                    onClick={() => onSelect(group.code_group_id)}
                    aria-pressed={selectedId === group.code_group_id}
                >
                    <span className="flex flex-col">
                        <span>{group.group_name}</span>
                        <small>{group.group_code}</small>
                    </span>
                    <small>
                        {group.protected
                            ? "보호"
                            : group.use_yn === "Y"
                                ? "사용"
                                : "미사용"}
                    </small>
                </Button>
            ))}

            {/* 조회 결과가 없는 경우 */}
            {!groups.length && (
                <p className="text-slate-500">
                    조회된 그룹이 없습니다.
                </p>
            )}

        </div>
    );
}
