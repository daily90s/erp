/**
 * ============================================================
 * 로그인 ID 유효성 검사
 * ============================================================
 */

/**
 * 로그인 ID 길이 제한
 */
export const LOGIN_ID_MIN_LENGTH = 4;
export const LOGIN_ID_MAX_LENGTH = 20;

/**
 * 로그인 ID 입력 조건 안내 메시지
 */
export const LOGIN_ID_VALIDATION_MESSAGE =
    "영문 소문자와 숫자를 사용하여 4~20자로 입력해 주세요.";

/**
 * 로그인 ID 정규화
 *
 * - 영문 대문자를 소문자로 변환
 */
export function normalizeLoginId(value: string): string {
    return value.toLowerCase();
}

/**
 * 로그인 ID 화면 입력값 처리
 *
 * - 영문 대문자를 소문자로 변환
 * - 영문 소문자 및 숫자 이외의 문자 제거
 * - 최대 입력 길이 제한
 */
export function sanitizeLoginId(value: string): string {
    return normalizeLoginId(value)
        .replace(/[^a-z0-9]/g, "")
        .slice(0, LOGIN_ID_MAX_LENGTH);
}

/**
 * 로그인 ID 유효성 검사
 *
 * - 4~20자
 * - 영문 소문자 및 숫자만 허용
 */
export function validateLoginId(value: string): boolean {
    return (
        value.length >= LOGIN_ID_MIN_LENGTH &&
        value.length <= LOGIN_ID_MAX_LENGTH &&
        /^[a-z0-9]+$/.test(value)
    );
}

/**
 * ============================================================
 * 비밀번호 유효성 검사
 * ============================================================
 */

/**
 * 비밀번호 길이 제한
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 20;

/**
 * 비밀번호 입력 조건 안내 메시지
 */
export const PASSWORD_VALIDATION_MESSAGE =
    "영문, 숫자, 특수문자를 조합하여 8~20자로 입력해 주세요.";

/**
 * 비밀번호 유효성 검사
 *
 * - 8~20자
 * - 영문 대·소문자 허용
 * - 영문, 숫자, 특수문자 필수 포함
 * - 한글 및 공백 불허
 */
export function validatePassword(value: string): boolean {
    return (
        value.length >= PASSWORD_MIN_LENGTH &&
        value.length <= PASSWORD_MAX_LENGTH &&
        /^[!-~]+$/.test(value) &&
        /[a-zA-Z]/.test(value) &&
        /[0-9]/.test(value) &&
        /[^a-zA-Z0-9]/.test(value)
    );
}

/**
 * ============================================================
 * 이메일 유효성 검사
 * ============================================================
 */

/**
 * 이메일 최대 입력 길이
 */
export const EMAIL_MAX_LENGTH = 255;

/**
 * 이메일 유효성 검사
 *
 * - 앞뒤 공백 제거
 * - 빈 문자열 불허
 * - 최대 255자
 * - 이메일 형식 검사
 *
 * @param value 이메일
 * @returns 유효성 검사 결과
 */
export function validateEmail(value: string): boolean {
    const normalizedValue = value.trim();

    return (
        normalizedValue.length > 0 &&
        normalizedValue.length <= EMAIL_MAX_LENGTH &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedValue)
    );
}

/**
 * ============================================================
 * 우편번호 및 주소 유효성 검사
 * ============================================================
 */

/**
 * 국내 우편번호 입력 길이
 */
export const POSTAL_CODE_LENGTH = 5;

/**
 * 기본 주소 및 상세 주소 최대 입력 길이
 */
export const ADDRESS_MAX_LENGTH = 255;
export const ADDRESS_DETAIL_MAX_LENGTH = 255;

/**
 * 우편번호 유효성 검사
 *
 * - 앞뒤 공백 제거
 * - 숫자 5자리만 허용
 *
 * @param value 우편번호
 * @returns 유효성 검사 결과
 */
export function validatePostalCode(value: string): boolean {
    const normalizedValue = value.trim();

    return (
        normalizedValue.length === POSTAL_CODE_LENGTH &&
        /^\d+$/.test(normalizedValue)
    );
}

/**
 * 기본 주소 유효성 검사
 *
 * - 앞뒤 공백 제거
 * - 빈 문자열 불허
 * - 최대 255자
 *
 * @param value 기본 주소
 * @returns 유효성 검사 결과
 */
export function validateAddress(value: string): boolean {
    const normalizedValue = value.trim();

    return (
        normalizedValue.length > 0 &&
        normalizedValue.length <= ADDRESS_MAX_LENGTH
    );
}

/**
 * 상세 주소 유효성 검사
 *
 * - 앞뒤 공백 제거
 * - 빈 문자열 불허
 * - 최대 255자
 *
 * @param value 상세 주소
 * @returns 유효성 검사 결과
 */
export function validateAddressDetail(value: string): boolean {
    const normalizedValue = value.trim();

    return (
        normalizedValue.length > 0 &&
        normalizedValue.length <= ADDRESS_DETAIL_MAX_LENGTH
    );
}

/**
 * ============================================================
 * 사원 기본정보 유효성 검사
 * ============================================================
 */

/**
 * 사원 기본정보 입력 타입
 *
 * - 회원가입 및 내 정보 수정에서 공통 사용
 * - 이메일 및 주소는 필수 입력
 * - 본인인증과 관련된 휴대전화 번호는 제외
 */
export interface EmployeeBasicInfoInput {
    personalEmail: string;
    postalCode: string;
    address: string;
    addressDetail: string;
}

/**
 * 사원 기본정보 정규화
 *
 * - 각 입력값의 앞뒤 공백 제거
 * - 원본 입력 객체는 변경하지 않음
 * - 허용된 개인정보 항목만 반환
 *
 * @param basicInfo 사원 기본정보
 * @returns 정규화된 사원 기본정보
 */
export function normalizeEmployeeBasicInfo(
    basicInfo: EmployeeBasicInfoInput
): EmployeeBasicInfoInput {
    return {
        personalEmail: basicInfo.personalEmail.trim(),
        postalCode: basicInfo.postalCode.trim(),
        address: basicInfo.address.trim(),
        addressDetail: basicInfo.addressDetail.trim(),
    };
}

/**
 * 사원 기본정보 공통 유효성 검사
 *
 * - 입력 데이터 객체 및 속성 타입 검증
 * - 이메일 및 주소 정규화
 * - 필수 개인정보 입력 여부 확인
 * - 이메일 및 주소 유효성 검사
 * - 검증 실패 시 오류 발생
 * - 검증 완료된 개인정보만 반환
 *
 * 회원가입 및 내 정보 수정에서 동일한
 * 개인정보 검증 정책을 적용하기 위해 사용합니다.
 *
 * 기존 회원가입 API의 오류 처리와 호환되도록
 * 기존 유효성 검사 오류 메시지를 유지합니다.
 *
 * @param basicInfo 사원 기본정보
 * @returns 검증 및 정규화가 완료된 사원 기본정보
 */
export function validateEmployeeBasicInfo(
    basicInfo: unknown
): EmployeeBasicInfoInput {
    /**
     * 입력 데이터 객체 검증
     */
    if (
        typeof basicInfo !== "object" ||
        basicInfo === null ||
        Array.isArray(basicInfo)
    ) {
        throw new Error(
            "사원 기본정보를 모두 입력해 주세요."
        );
    }

    /**
     * 입력 데이터 속성 및 타입 검증
     *
     * TypeScript 타입 선언과 별개로
     * 실제 요청 데이터의 타입을 검사합니다.
     */
    if (
        !("personalEmail" in basicInfo) ||
        !("postalCode" in basicInfo) ||
        !("address" in basicInfo) ||
        !("addressDetail" in basicInfo) ||
        typeof basicInfo.personalEmail !== "string" ||
        typeof basicInfo.postalCode !== "string" ||
        typeof basicInfo.address !== "string" ||
        typeof basicInfo.addressDetail !== "string"
    ) {
        throw new Error(
            "사원 기본정보를 모두 입력해 주세요."
        );
    }

    /**
     * 사원 기본정보 정규화
     *
     * 허용된 개인정보 항목만 신규 객체에 포함합니다.
     */
    const normalizedBasicInfo =
        normalizeEmployeeBasicInfo({
            personalEmail: basicInfo.personalEmail,
            postalCode: basicInfo.postalCode,
            address: basicInfo.address,
            addressDetail: basicInfo.addressDetail,
        });

    const {
        personalEmail,
        postalCode,
        address,
        addressDetail,
    } = normalizedBasicInfo;

    /**
     * 개인 이메일 필수 입력 여부 검사
     */
    if (!personalEmail) {
        throw new Error("이메일을 입력해 주세요.");
    }

    /**
     * 개인 이메일 유효성 검사
     */
    if (!validateEmail(personalEmail)) {
        throw new Error("유효하지 않은 이메일입니다.");
    }

    /**
     * 우편번호 유효성 검사
     */
    if (!validatePostalCode(postalCode)) {
        throw new Error("유효하지 않은 우편번호입니다.");
    }

    /**
     * 기본 주소 필수 입력 여부 검사
     */
    if (!address) {
        throw new Error("기본 주소를 입력해 주세요.");
    }

    /**
     * 기본 주소 최대 입력 길이 검사
     */
    if (!validateAddress(address)) {
        throw new Error("기본 주소가 너무 깁니다.");
    }

    /**
     * 상세 주소 필수 입력 여부 검사
     */
    if (!addressDetail) {
        throw new Error("상세 주소를 입력해 주세요.");
    }

    /**
     * 상세 주소 최대 입력 길이 검사
     */
    if (!validateAddressDetail(addressDetail)) {
        throw new Error("상세 주소가 너무 깁니다.");
    }

    /**
     * 검증 및 정규화가 완료된 사원 기본정보 반환
     */
    return normalizedBasicInfo;
}