/**
 * 로그인 ID 길이 제한
 */
export const LOGIN_ID_MIN_LENGTH = 4;
export const LOGIN_ID_MAX_LENGTH = 20;

/**
 * 비밀번호 길이 제한
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 20;

/**
 * 로그인 ID 입력 조건 안내 메시지
 */
export const LOGIN_ID_VALIDATION_MESSAGE =
    "영문 소문자와 숫자를 사용하여 4~20자로 입력해 주세요.";

/**
 * 비밀번호 입력 조건 안내 메시지
 */
export const PASSWORD_VALIDATION_MESSAGE =
    "영문, 숫자, 특수문자를 조합하여 8~20자로 입력해 주세요.";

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