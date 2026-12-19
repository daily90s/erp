import type {
    CodeInput,
    GroupInput,
} from "./types";

/**
 * 공통코드 처리 오류
 *
 * - 입력값 검증 오류
 * - 공통코드 관리 정책 위반
 * - HTTP 상태 코드 및 오류 메시지 전달
 */
export class CommonCodeError extends Error {

    constructor(
        public readonly status: number,
        message: string
    ) {
        super(message);
        this.name = "CommonCodeError";
    }
}

/**
 * API 요청 데이터의 객체 형식 검증
 *
 * - null, 배열, 객체가 아닌 데이터는 허용하지 않음
 */
function record(
    value: unknown
): Record<string, unknown> {

    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value)
    ) {
        throw new CommonCodeError(
            400,
            "잘못된 입력값입니다."
        );
    }

    return value as Record<string, unknown>;
}

/**
 * 공통코드 및 그룹 코드 검증
 *
 * - 첫 글자는 영문 대문자
 * - 영문 대문자, 숫자, 언더스코어만 허용
 * - 최대 50자
 */
export function validateCodeKey(
    value: unknown
): string {

    if (
        typeof value !== "string" ||
        !/^[A-Z][A-Z0-9_]{0,49}$/.test(value)
    ) {
        throw new CommonCodeError(
            400,
            "코드는 영문 대문자, 숫자, 언더스코어만 사용해 주세요."
        );
    }

    return value;
}

/**
 * 공통코드 및 그룹 식별값 검증
 *
 * - 양의 정수만 허용
 * - MySQL INT 자료형의 최대 범위 제한
 */
export function validateId(
    value: unknown
): number {

    if (
        typeof value !== "number" ||
        !Number.isSafeInteger(value) ||
        value <= 0 ||
        value > 2147483647
    ) {
        throw new CommonCodeError(
            400,
            "유효하지 않은 식별값입니다."
        );
    }

    return value;
}

/**
 * API 경로에서 전달받은 식별값 검증
 *
 * - 양의 십진 정수 문자열만 허용
 * - 숫자 변환 후 공통 식별값 검증 수행
 */
export function validatePathId(
    value: string
): number {

    if (!/^[1-9][0-9]*$/.test(value)) {
        throw new CommonCodeError(
            400,
            "유효하지 않은 식별값입니다."
        );
    }

    return validateId(Number(value));
}

/**
 * 공통코드 및 그룹 표시 명칭 검증
 *
 * - 필수 입력값
 * - 앞뒤 공백 제거
 * - 최대 100자
 */
function name(
    value: unknown
): string {

    if (
        typeof value !== "string" ||
        !value.trim() ||
        value.trim().length > 100
    ) {
        throw new CommonCodeError(
            400,
            "명칭을 100자 이내로 입력해 주세요."
        );
    }

    return value.trim();
}

/**
 * 비고 입력값 검증 및 정규화
 *
 * - 선택 입력값
 * - 최대 500자
 * - 빈 문자열 및 공백만 입력된 경우 null 반환
 */
function remark(
    value: unknown
): string | null {

    if (
        value === null ||
        value === undefined ||
        value === ""
    ) {
        return null;
    }

    if (
        typeof value !== "string" ||
        value.length > 500
    ) {
        throw new CommonCodeError(
            400,
            "비고는 500자 이내로 입력해 주세요."
        );
    }

    return value.trim() || null;
}

/**
 * 사용 여부 코드 검증
 *
 * - Y: 사용
 * - N: 미사용
 * - 정의되지 않은 값은 허용하지 않음
 */
function validateUseYn(
    value: unknown
): "Y" | "N" {

    if (
        value !== "Y" &&
        value !== "N"
    ) {
        throw new CommonCodeError(
            400,
            "사용 여부가 올바르지 않습니다."
        );
    }

    return value;
}

/**
 * 공통코드 그룹 등록 및 수정 데이터 검증
 *
 * - 그룹 코드
 * - 그룹 명칭
 * - 사용 여부
 * - 비고
 *
 * 검증 및 정규화된 데이터를 서비스 계층으로 전달합니다.
 */
export function validateGroupInput(
    value: unknown
): GroupInput {

    const input = record(value);

    return {
        group_code: validateCodeKey(input.group_code),
        group_name: name(input.group_name),
        use_yn: validateUseYn(input.use_yn),
        remark: remark(input.remark),
    };
}

/**
 * 상세코드 등록 및 수정 데이터 검증
 *
 * - 소속 코드 그룹 식별값
 * - 상세코드 및 표시 명칭
 * - 정렬 순서
 * - 사용 여부
 * - 비고
 *
 * 코드 중복 여부 및 보호 코드 변경 제한은
 * 서비스 계층에서 검증합니다.
 */
export function validateCodeInput(
    value: unknown
): CodeInput {

    const input = record(value);

    // 상세코드 정렬 순서
    const sort = input.sort_order;

    // 0 이상의 정수 및 MySQL INT 범위 검증
    if (
        typeof sort !== "number" ||
        !Number.isSafeInteger(sort) ||
        sort < 0 ||
        sort > 2147483647
    ) {
        throw new CommonCodeError(
            400,
            "정렬 순서는 0 이상의 정수로 입력해 주세요."
        );
    }

    return {
        code_group_id: validateId(input.code_group_id),
        code: validateCodeKey(input.code),
        code_name: name(input.code_name),
        sort_order: sort,
        use_yn: validateUseYn(input.use_yn),
        remark: remark(input.remark),
    };
}