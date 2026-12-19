import Input from "@/components/common/Input";
import Select from "@/components/common/Select";
import FormField from "@/components/common/FormField";
import Textarea from "@/components/common/Textarea";
import type {
    GroupInput,
} from "../types";

/**
 * 코드 그룹 입력 컴포넌트 Props
 */
interface CodeGroupFormProps {
    // 등록 또는 수정 중인 입력값
    value: GroupInput;

    // 상위 화면의 입력 상태 갱신
    onChange: (next: GroupInput) => void;

    // 기존 데이터 수정 여부
    existing: boolean;

    // 업무 연동 보호 그룹 여부
    protectedGroup: boolean;

    // 저장 중 입력 제한
    disabled: boolean;
}

/**
 * 코드 그룹 등록 및 수정 입력 영역
 *
 * - 입력값은 상위 화면에서 관리
 * - 기존 식별값은 변경할 수 없음
 * - 보호 그룹의 사용 여부 변경 제한
 *
 * 최종 입력값 검증 및 관리 권한 확인은 서버에서 수행합니다.
 */
export default function CodeGroupForm({
    value,
    onChange,
    existing,
    protectedGroup,
    disabled,
}: CodeGroupFormProps) {

    return (
        <fieldset
            disabled={disabled}
            className="space-y-4"
        >

            {/* 기존 식별 코드는 수정할 수 없음 */}
            <FormField
                id="code-group-key"
                label="그룹 코드"
                required
            >
                <Input
                    id="code-group-key"
                    value={value.group_code}
                    readOnly={existing}
                    maxLength={50}
                    onChange={e => onChange({
                        ...value,
                        group_code: e.target.value,
                    })}
                />
            </FormField>

            {/* 화면에 표시할 한글 명칭 입력 */}
            <FormField
                id="code-group-name"
                label="그룹 명칭"
                required
            >
                <Input
                    id="code-group-name"
                    value={value.group_name}
                    maxLength={100}
                    onChange={e => onChange({
                        ...value,
                        group_name: e.target.value,
                    })}
                />
            </FormField>

            {/* 보호 그룹의 사용 여부는 변경할 수 없음 */}
            <FormField
                id="code-group-active"
                label="사용 여부"
            >
                <Select
                    id="code-group-active"
                    value={value.use_yn}
                    disabled={protectedGroup}
                    onChange={e => onChange({
                        ...value,
                        use_yn: e.target.value === "Y" ? "Y" : "N",
                    })}
                >
                    <option value="Y">사용</option>
                    <option value="N">미사용</option>
                </Select>
            </FormField>

            {/* 관리용 비고 입력 */}
            <FormField
                id="code-group-note"
                label="비고"
            >
                <Textarea
                    id="code-group-note"
                    value={value.remark ?? ""}
                    maxLength={500}
                    onChange={e => onChange({
                        ...value,
                        remark: e.target.value,
                    })}
                />
            </FormField>
            {/* 업무 연동 보호 정책 안내 */}
            {protectedGroup && (
                <p className="text-sm text-slate-500">
                    업무에 연결된 그룹은 코드 변경, 삭제 및 비활성화가 제한됩니다.
                </p>
            )}
        </fieldset>
    );
}
