"use client";

import Button from "@/components/common/Button";
import Input from "@/components/common/Input";

import {
    useEffect,
    useId,
    useRef,
    useState,
    type FormEvent,
    type KeyboardEvent,
} from "react";
import {
    PASSWORD_MAX_LENGTH,
    PASSWORD_VALIDATION_MESSAGE,
    validatePassword,
} from "@/lib/validation";

/**
 * 비밀번호 변경 입력 데이터
 *
 * 새로운 비밀번호 확인값은 클라이언트에서
 * 입력값 일치 여부를 검증하기 위해 사용합니다.
 *
 * 실제 API 요청에는 현재 비밀번호와
 * 새로운 비밀번호만 전달합니다.
 */
interface PasswordChangeForm {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
}

/**
 * 비밀번호 입력 필드 구분
 *
 * PasswordChangeForm에 정의된 속성 이름만
 * 비밀번호 입력 필드 이름으로 사용할 수 있습니다.
 */
type PasswordFieldName = keyof PasswordChangeForm;

/**
 * 비밀번호 표시 상태
 *
 * 각 비밀번호 입력 필드의 표시 여부를
 * 독립적으로 관리합니다.
 */
type PasswordVisibility = Record<PasswordFieldName, boolean>;

/**
 * 비밀번호 변경 API 응답 데이터
 *
 * @property success 비밀번호 변경 성공 여부
 * @property message 비밀번호 변경 처리 결과 메시지
 */
interface PasswordChangeResponse {
    success: boolean;
    message: string;
}

/**
 * 비밀번호 변경 요청 처리 결과
 *
 * HTTP 응답 상태 및 응답 데이터 검증 결과를
 * 클라이언트에서 사용할 수 있는 유형으로 구분합니다.
 *
 * - SUCCESS: 비밀번호 변경 성공
 * - VALIDATION_ERROR: 입력값 검증 실패
 * - UNAUTHORIZED: 사용자 인증 실패
 * - CONFLICT: 동시 변경 요청 충돌
 * - REQUEST_ERROR: 허용되지 않는 요청
 * - UNKNOWN_RESULT: 비밀번호 변경 결과 확인 불가
 *
 * AuthProvider에서는 각 결과 유형에 따라
 * 인증 상태 갱신 및 로그인 화면 이동 여부를 결정합니다.
 */
export type PasswordChangeResult =
    | {
    type: "SUCCESS";
    message: string;
}
    | {
    type: "VALIDATION_ERROR";
    message: string;
}
    | {
    type: "UNAUTHORIZED";
    message: string;
}
    | {
    type: "CONFLICT";
    message: string;
}
    | {
    type: "REQUEST_ERROR";
    message: string;
}
    | {
    type: "UNKNOWN_RESULT";
    message: string;
};

/**
 * 비밀번호 변경 요청 관리 정보
 *
 * 요청마다 독립적인 AbortController와
 * 타임아웃 타이머를 관리합니다.
 *
 * 객체의 동일성을 비교하여 이전 요청의 응답이
 * 현재 모달 상태에 반영되는 것을 방지합니다.
 *
 * @property controller 요청 중단 컨트롤러
 * @property timeoutTimer 요청 타임아웃 타이머
 */
interface PasswordChangeRequest {
    controller: AbortController;
    timeoutTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * 비밀번호 변경 인증 유형
 */
type PasswordChangeAuthenticationType =
    | "NORMAL"
    | "PASSWORD_CHANGE_REQUIRED";

/**
 * 비밀번호 변경 모달 Props
 *
 * @property isOpen 모달 표시 여부
 * @property submitting 비밀번호 변경 요청 진행 여부
 * @property authenticationInvalidated 기존 인증 무효화 여부
 * @property onClose 모달 종료 처리
 * @property onSubmitStart 비밀번호 변경 요청 시작 처리
 * @property onSubmitResult 비밀번호 변경 요청 결과 처리
 */
interface ChangePasswordModalProps {
    isOpen: boolean;
    submitting: boolean;
    authenticationInvalidated: boolean;
    onClose: () => void;
    onSubmitStart: () => boolean;
    onSubmitResult: (
        result: PasswordChangeResult
    ) => Promise<void>;
    authenticationType?: PasswordChangeAuthenticationType;
}

/**
 * 개별 비밀번호 입력 필드 Props
 *
 * @property id 입력 필드 ID
 * @property label 입력 필드 명칭
 * @property name 입력 필드 이름
 * @property value 입력값
 * @property visible 비밀번호 표시 여부
 * @property disabled 입력 및 버튼 비활성화 여부
 * @property autoComplete 브라우저 자동 완성 유형
 * @property maxLength 최대 입력 길이
 * @property onChange 입력값 변경 처리
 * @property onToggleVisibility 비밀번호 표시 상태 변경
 */
interface PasswordInputProps {
    id: string;
    label: string;
    name: PasswordFieldName;
    value: string;
    visible: boolean;
    disabled: boolean;
    autoComplete: "current-password" | "new-password";
    maxLength?: number;
    onChange: (
        name: PasswordFieldName,
        value: string
    ) => void;
    onToggleVisibility: (
        name: PasswordFieldName
    ) => void;
}

/**
 * 비밀번호 변경 입력 데이터 초기값
 */
const EMPTY_PASSWORD_FORM: PasswordChangeForm = {
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
};

/**
 * 비밀번호 표시 상태 초기값
 *
 * 모든 비밀번호 입력 필드는 기본적으로
 * 입력값을 숨긴 상태로 표시합니다.
 */
const INITIAL_PASSWORD_VISIBILITY: PasswordVisibility = {
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
};

/**
 * 비밀번호 변경 요청 타임아웃
 *
 * 단위: 밀리초
 *
 * HTTP 요청 및 응답 본문 처리에 대한
 * 최대 대기 시간을 30초로 제한합니다.
 *
 * 클라이언트 요청 중단은 서버에서 실행 중인
 * DB 작업의 취소를 보장하지 않습니다.
 */
const PASSWORD_CHANGE_REQUEST_TIMEOUT_MS = 30_000;

/**
 * 비밀번호 변경 결과 확인 불가 메시지
 *
 * 네트워크 오류, 서버 오류 또는 잘못된 응답으로
 * 비밀번호 변경 결과를 확인할 수 없는 경우 사용합니다.
 *
 * 서버에서 이미 비밀번호 변경이 완료되었을
 * 가능성이 있으므로 변경 실패로 단정하지 않습니다.
 */
const PASSWORD_CHANGE_UNKNOWN_RESULT_MESSAGE =
    "비밀번호 변경 결과를 확인할 수 없습니다. 로그인 상태를 다시 확인해 주세요.";

/**
 * 비밀번호 변경 후속 처리 오류 메시지
 *
 * API 요청 결과를 전달받은 상위 인증 컴포넌트에서
 * 후속 처리 중 예외가 발생한 경우 사용합니다.
 *
 * API 처리 결과와 인증 후속 처리 오류를
 * 서로 구분하기 위한 메시지입니다.
 */
const PASSWORD_CHANGE_RESULT_HANDLING_ERROR_MESSAGE =
    "인증 상태 처리 중 오류가 발생했습니다. 페이지를 새로고침하여 로그인 상태를 다시 확인해 주세요.";

/**
 * 비밀번호 변경 API 응답 데이터 유효성 검사
 *
 * TypeScript의 인터페이스는 컴파일 시점에만
 * 타입을 검사하며 실제 API 응답 데이터의
 * 구조까지 보장하지 않습니다.
 *
 * 따라서 외부에서 전달받은 응답 데이터는
 * unknown 타입으로 처리하고 실제 속성 및
 * 데이터 타입을 검사합니다.
 *
 * @param value 검사할 API 응답 데이터
 * @returns 비밀번호 변경 API 응답 구조 일치 여부
 */
function isPasswordChangeResponse(
    value: unknown
): value is PasswordChangeResponse {

    /**
     * 객체 타입 및 null 여부 검사
     */
    if (
        typeof value !== "object" ||
        value === null ||
        Array.isArray(value)
    ) {
        return false;
    }

    /**
     * 필수 응답 속성 및 데이터 타입 검사
     */
    return (
        "success" in value &&
        typeof value.success === "boolean" &&
        "message" in value &&
        typeof value.message === "string" &&
        value.message.trim().length > 0
    );
}

/**
 * 비밀번호 변경 API 응답 처리
 *
 * HTTP 응답 상태와 응답 데이터의 success 값을
 * 함께 확인하여 비밀번호 변경 결과를 분류합니다.
 *
 * HTTP 200 응답만으로 비밀번호 변경 성공을
 * 판단하지 않으며 정상적인 응답 구조와
 * success 값이 true인지 함께 검사합니다.
 *
 * 예상하지 못한 응답이나 잘못된 응답 데이터는
 * 비밀번호 변경 결과 확인 불가로 처리합니다.
 *
 * @param response 비밀번호 변경 API HTTP 응답
 * @returns 비밀번호 변경 요청 처리 결과
 */
async function parsePasswordChangeResponse(
    response: Response
): Promise<PasswordChangeResult> {

    /**
     * API 응답 데이터 조회
     *
     * JSON 파싱 오류 및 응답 본문 읽기 오류는
     * null로 처리한 후 응답 구조를 검사합니다.
     */
    const data: unknown =
        await response.json().catch(() => null);

    /**
     * 비밀번호 변경 API 응답 구조 검사
     */
    if (!isPasswordChangeResponse(data)) {
        return {
            type: "UNKNOWN_RESULT",
            message: PASSWORD_CHANGE_UNKNOWN_RESULT_MESSAGE,
        };
    }

    /**
     * 비밀번호 변경 성공 응답 검사
     */
    if (
        response.status === 200 &&
        data.success === true
    ) {
        return {
            type: "SUCCESS",
            message: data.message,
        };
    }

    /**
     * HTTP 상태와 응답 데이터 불일치 검사
     */
    if (data.success !== false) {
        return {
            type: "UNKNOWN_RESULT",
            message: PASSWORD_CHANGE_UNKNOWN_RESULT_MESSAGE,
        };
    }

    /**
     * HTTP 오류 상태별 요청 결과 분류
     */
    switch (response.status) {

        /**
         * 비밀번호 입력값 검증 실패
         *
         * 현재 비밀번호 불일치 및 새로운 비밀번호
         * 생성 정책 위반 등이 해당합니다.
         */
        case 400:
            return {
                type: "VALIDATION_ERROR",
                message: data.message,
            };

        /**
         * 사용자 인증 실패
         *
         * 인증 정보 만료, 계정 비활성화 또는
         * 인증 버전 불일치 등이 해당합니다.
         */
        case 401:
            return {
                type: "UNAUTHORIZED",
                message: data.message,
            };

        /**
         * 허용되지 않는 요청
         *
         * - HTTP 403: 허용되지 않는 요청 출처
         * - HTTP 415: 지원하지 않는 Content-Type
         */
        case 403:
        case 415:
            return {
                type: "REQUEST_ERROR",
                message: data.message,
            };

        /**
         * 비밀번호 변경 요청 충돌
         *
         * 다른 요청에서 비밀번호 또는 계정 상태가
         * 변경되었을 가능성이 있으므로
         * 최신 인증 상태를 다시 확인해야 합니다.
         */
        case 409:
            return {
                type: "CONFLICT",
                message: data.message,
            };

        /**
         * 서버 오류 및 예상하지 못한 HTTP 응답
         *
         * 비밀번호 변경이 이미 완료되었을 가능성이
         * 있으므로 단순한 변경 실패로 처리하지 않습니다.
         */
        default:
            return {
                type: "UNKNOWN_RESULT",
                message: PASSWORD_CHANGE_UNKNOWN_RESULT_MESSAGE,
            };
    }
}

/**
 * 비밀번호 변경 요청 타이머 정리
 *
 * 요청 완료, 오류 및 컴포넌트 종료 시
 * 공통으로 사용하는 타이머 정리 함수입니다.
 *
 * 반복 호출하더라도 안전하게 처리할 수 있도록
 * 타이머 정리 후 참조를 null로 초기화합니다.
 *
 * @param request 비밀번호 변경 요청 관리 정보
 */
function clearPasswordChangeRequestTimer(
    request: PasswordChangeRequest
): void {

    if (request.timeoutTimer !== null) {

        clearTimeout(request.timeoutTimer);

        request.timeoutTimer = null;
    }
}

/**
 * 비밀번호 변경 API 요청
 *
 * - 동일 출처 인증 쿠키 전달
 * - JSON 형식의 요청 데이터 전달
 * - 인증 관련 응답 캐싱 방지
 * - 다른 URL로의 자동 리다이렉트 방지
 * - AbortSignal을 통한 요청 중단 지원
 * - HTTP 응답 상태 및 응답 데이터 검사
 * - 네트워크 오류 처리
 *
 * 사용자 ID, 인증 버전 및 새로운 비밀번호
 * 확인값은 서버에 전달하지 않습니다.
 *
 * 비밀번호는 입력한 원본 값 그대로 전달하며
 * trim 등의 정규화 처리를 수행하지 않습니다.
 *
 * @param currentPassword 현재 비밀번호
 * @param newPassword 새로운 비밀번호
 * @param signal 요청 중단 신호
 * @returns 비밀번호 변경 요청 처리 결과
 */
async function requestPasswordChange(
    currentPassword: string,
    newPassword: string,
    signal: AbortSignal,
    authenticationType: PasswordChangeAuthenticationType
): Promise<PasswordChangeResult> {

    try {

        /**
         * 비밀번호 변경 API 호출
         */
        const response = await fetch(
            "/api/auth/change-password",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                credentials: "same-origin",
                cache: "no-store",
                redirect: "error",
                signal,
                body: JSON.stringify({
                    currentPassword,
                    newPassword,
                    authenticationType,
                }),
            }
        );

        /**
         * HTTP 응답 및 응답 데이터 처리
         *
         * 응답 본문 처리가 완료될 때까지
         * 요청 타임아웃을 유지합니다.
         */
        const result =
            await parsePasswordChangeResponse(response);

        /**
         * 응답 처리 중 요청이 중단되었는지 확인
         */
        if (signal.aborted) {
            return {
                type: "UNKNOWN_RESULT",
                message: PASSWORD_CHANGE_UNKNOWN_RESULT_MESSAGE,
            };
        }

        return result;

    } catch {

        /**
         * 비밀번호 변경 결과 확인 불가 처리
         *
         * 네트워크 오류 또는 요청 중단이 발생해도
         * 서버에서 비밀번호 변경이 이미 완료되었을
         * 가능성이 존재합니다.
         *
         * 비밀번호 변경 요청을 자동으로 재시도하지 않으며
         * 요청 데이터 및 오류 객체를 기록하지 않습니다.
         */
        return {
            type: "UNKNOWN_RESULT",
            message: PASSWORD_CHANGE_UNKNOWN_RESULT_MESSAGE,
        };
    }
}

/**
 * 비밀번호 표시 및 숨기기 아이콘
 *
 * 별도의 아이콘 라이브러리를 설치하지 않고
 * SVG를 이용하여 아이콘을 표시합니다.
 *
 * @param visible 현재 비밀번호 표시 여부
 */
function PasswordVisibilityIcon({
                                    visible,
                                }: {
    visible: boolean;
}) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
            aria-hidden="true"
        >
            {visible ? (
                <>
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />

                    <circle
                        cx="12"
                        cy="12"
                        r="3"
                    />
                </>
            ) : (
                <>
                    <path d="m3 3 18 18" />

                    <path d="M10.6 10.7a2 2 0 0 0 2.7 2.7" />

                    <path d="M9.9 5.2A11 11 0 0 1 12 5c6.4 0 10 7 10 7a15 15 0 0 1-3.2 4.1" />

                    <path d="M6.2 6.2C3.5 8.3 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.8-1.8" />
                </>
            )}
        </svg>
    );
}

/**
 * 공통 비밀번호 입력 필드
 *
 * - 입력 필드 명칭 표시
 * - 필수 입력 항목 표시
 * - 비밀번호 입력값 관리
 * - 비밀번호 표시 및 숨기기
 * - 브라우저 비밀번호 자동 완성 지원
 * - 요청 진행 중 입력 및 버튼 비활성화
 *
 * 비밀번호 변경 모달 내부에서 사용하는
 * 공통 입력 컴포넌트입니다.
 */
function PasswordInput({
                           id,
                           label,
                           name,
                           value,
                           visible,
                           disabled,
                           autoComplete,
                           maxLength,
                           onChange,
                           onToggleVisibility,
                       }: PasswordInputProps) {
    return (
        <div className="space-y-2">

            {/* 입력 필드 명칭 */}
            <label
                htmlFor={id}
                className="block text-sm font-medium text-slate-700"
            >
                {label}

                <span className="ml-1 text-red-500">
                    *
                </span>
            </label>

            {/* 비밀번호 입력 영역 */}
            <div className="relative">

                <Input
                    id={id}
                    name={name}
                    type={visible ? "text" : "password"}
                    value={value}
                    autoComplete={autoComplete}
                    maxLength={maxLength}
                    disabled={disabled}
                    required
                    spellCheck={false}
                    autoCapitalize="none"
                    placeholder={`${label} 입력`}
                    onChange={(event) =>
                        onChange(
                            name,
                            event.target.value
                        )
                    }
                    className="w-full !pr-12 disabled:cursor-not-allowed disabled:opacity-60"
                />

                {/* 비밀번호 표시 및 숨기기 버튼 */}
                <button
                    type="button"
                    disabled={disabled}
                    aria-label={
                        visible
                            ? `${label} 숨기기`
                            : `${label} 표시`
                    }
                    aria-controls={id}
                    onClick={() =>
                        onToggleVisibility(name)
                    }
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <PasswordVisibilityIcon
                        visible={visible}
                    />
                </button>

            </div>
        </div>
    );
}

/**
 * 비밀번호 변경 모달
 *
 * 모달이 닫히면 내부 컴포넌트를 언마운트하여
 * 비밀번호 입력 상태 및 요청 관리 정보를 정리합니다.
 *
 * 단순히 JSX를 숨기는 방식과 달리
 * 모달 내부 컴포넌트의 생명주기를 종료하므로
 * 다시 열었을 때 새로운 초기 상태를 사용합니다.
 *
 * 상위 AuthProvider에서는 요청 진행 중에
 * 모달을 강제로 닫지 않도록 관리해야 합니다.
 */
export default function ChangePasswordModal(
    props: ChangePasswordModalProps
) {

    if (!props.isOpen) {
        return null;
    }

    return (
        <ChangePasswordModalContent
            {...props}
        />
    );
}

/**
 * 비밀번호 변경 모달 내부 컴포넌트
 *
 * - 비밀번호 입력 및 표시 상태 관리
 * - 공통 비밀번호 생성 정책 안내
 * - 비밀번호 변경 입력값 유효성 검사
 * - 비밀번호 변경 API 호출
 * - API 응답 데이터 유효성 검사
 * - HTTP 응답 상태별 요청 결과 분류
 * - 동기적 중복 요청 방지
 * - 요청 타임아웃 및 요청 중단
 * - 요청 생명주기 및 리소스 관리
 * - 상위 인증 컴포넌트에 요청 결과 전달
 * - 인증 무효화 시 비밀번호 입력값 초기화
 * - 유효성 검사 및 API 오류 메시지 표시
 * - 모달 포커스 설정 및 복구
 * - 모달 내부 키보드 포커스 순환
 * - ESC 키를 통한 모달 종료
 *
 * 인증 상태 갱신 및 로그인 화면 이동은
 * 상위 AuthProvider에서 관리합니다.
 */
function ChangePasswordModalContent({
                                        submitting,
                                        authenticationInvalidated,
                                        onClose,
                                        onSubmitStart,
                                        onSubmitResult,
                                        authenticationType = "NORMAL",
                                    }: ChangePasswordModalProps) {

    /**
     * 모달 및 입력 필드 고유 ID
     *
     * label, 입력 필드 및 모달 제목을
     * 접근성 속성을 통해 연결합니다.
     */
    const modalId = useId();

    const titleId = `${modalId}-title`;

    const descriptionId = `${modalId}-description`;

    const currentPasswordId =
        `${modalId}-current-password`;

    const newPasswordId =
        `${modalId}-new-password`;

    const confirmPasswordId =
        `${modalId}-confirm-password`;

    /**
     * 모달 요소 참조
     *
     * 초기 포커스 설정 및 모달 내부
     * 키보드 포커스 관리를 위해 사용합니다.
     */
    const modalRef = useRef<HTMLDivElement>(null);

    /**
     * 현재 진행 중인 비밀번호 변경 요청
     *
     * React 렌더링 완료 여부와 관계없이
     * 동기적으로 요청 상태를 확인합니다.
     *
     * null이면 진행 중인 요청이 없는 상태이며
     * 요청 객체가 존재하면 중복 요청을 차단합니다.
     */
    const activeRequestRef =
        useRef<PasswordChangeRequest | null>(null);

    /**
     * 비밀번호 입력 데이터
     *
     * 비밀번호는 현재 컴포넌트 내부에서만 관리하며
     * 전역 인증 상태 및 브라우저 저장소에 저장하지 않습니다.
     */
    const [form, setForm] =
        useState<PasswordChangeForm>(
            EMPTY_PASSWORD_FORM
        );

    /**
     * 비밀번호 표시 상태
     *
     * 각 입력 필드의 표시 여부를
     * 독립적으로 관리합니다.
     */
    const [visibility, setVisibility] =
        useState<PasswordVisibility>(
            INITIAL_PASSWORD_VISIBILITY
        );

    /**
     * 비밀번호 변경 오류 메시지
     *
     * 입력값 검증 및 API 요청 과정에서
     * 발생한 오류 메시지를 관리합니다.
     */
    const [formError, setFormError] =
        useState<string>("");

    /**
     * 비밀번호 변경 후속 처리 오류 상태
     *
     * 상위 인증 컴포넌트의 결과 처리 콜백에서
     * 예상하지 못한 예외가 발생한 경우 사용합니다.
     *
     * 인증 상태를 확정할 수 없는 상황에서
     * 추가 비밀번호 변경 요청을 차단합니다.
     */
    const [resultHandlingFailed, setResultHandlingFailed] =
        useState<boolean>(false);

    /**
     * 이전 인증 무효화 상태
     *
     * 상위 컴포넌트에서 전달받은 인증 무효화 상태가
     * 변경되었는지 확인하기 위해 사용합니다.
     */
    const [
        previousAuthenticationInvalidated,
        setPreviousAuthenticationInvalidated,
    ] = useState(authenticationInvalidated);

    /**
     * 인증 무효화 상태 변경 처리
     *
     * 비밀번호 변경 API 응답보다 SSE 인증 무효화
     * 이벤트가 먼저 도착할 수 있습니다.
     *
     * 인증이 무효화된 경우 입력값과 표시 상태는
     * 즉시 초기화하지만 진행 중인 API 요청은 유지합니다.
     *
     * 조건부 상태 조정을 사용하여 이전 비밀번호가
     * 화면에 다시 표시되는 것을 방지합니다.
     */
    if (
        previousAuthenticationInvalidated !==
        authenticationInvalidated
    ) {

        setPreviousAuthenticationInvalidated(
            authenticationInvalidated
        );

        if (authenticationInvalidated) {

            setForm(EMPTY_PASSWORD_FORM);

            setVisibility(INITIAL_PASSWORD_VISIBILITY);

            setFormError("");
        }
    }

    /**
     * 모달 입력 및 버튼 비활성화 여부
     *
     * - 비밀번호 변경 요청 진행 중
     * - 기존 인증 무효화
     * - 인증 후속 처리 오류 발생
     */
    const interactionDisabled =
        submitting ||
        authenticationInvalidated ||
        resultHandlingFailed;

    /**
     * 모달 초기 포커스 설정 및 복구
     *
     * 모달이 열리면 현재 비밀번호 입력 필드에
     * 포커스를 설정합니다.
     *
     * 모달이 종료되면 기존 포커스 대상이
     * 화면에 존재하는 경우에만 복구합니다.
     */
    useEffect(() => {

        const previousFocusedElement =
            document.activeElement;

        const focusFrame = requestAnimationFrame(() => {

            const currentPasswordInput =
                modalRef.current?.querySelector<HTMLInputElement>(
                    'input[name="currentPassword"]'
                );

            if (
                currentPasswordInput &&
                !currentPasswordInput.disabled
            ) {
                currentPasswordInput.focus();
            } else {
                modalRef.current?.focus();
            }
        });

        return () => {

            cancelAnimationFrame(focusFrame);

            if (
                previousFocusedElement instanceof HTMLElement &&
                previousFocusedElement.isConnected
            ) {
                previousFocusedElement.focus();
            }
        };

    }, []);

    /**
     * 요청 진행 및 인증 상태 변경 시 포커스 관리
     *
     * 모든 입력 필드와 버튼이 비활성화된 경우
     * 모달 자체에 포커스를 설정합니다.
     *
     * 입력이 다시 허용되면 현재 비밀번호
     * 입력 필드에 포커스를 설정합니다.
     */
    useEffect(() => {

        const focusFrame = requestAnimationFrame(() => {

            if (interactionDisabled) {

                modalRef.current?.focus();

                return;
            }

            const currentPasswordInput =
                modalRef.current?.querySelector<HTMLInputElement>(
                    'input[name="currentPassword"]'
                );

            currentPasswordInput?.focus();
        });

        return () => {
            cancelAnimationFrame(focusFrame);
        };

    }, [interactionDisabled]);

    /**
     * 컴포넌트 종료 시 요청 리소스 정리
     *
     * 모달이 강제로 종료되거나 컴포넌트가
     * 언마운트되는 경우 실행합니다.
     *
     * 현재 요청 참조를 먼저 제거하여 이후 도착하는
     * 응답이 종료된 컴포넌트에 반영되지 않도록 합니다.
     *
     * 타이머를 정리한 후 진행 중인 요청을 중단합니다.
     */
    useEffect(() => {

        return () => {

            const request =
                activeRequestRef.current;

            activeRequestRef.current = null;

            if (!request) {
                return;
            }

            clearPasswordChangeRequestTimer(request);

            request.controller.abort();
        };

    }, []);

    /**
     * 비밀번호 입력값 변경
     *
     * 요청 진행 중이거나 인증 상태가 유효하지 않은
     * 경우에는 입력값 변경을 허용하지 않습니다.
     *
     * 비밀번호는 입력한 원본 값을 그대로 저장하며
     * trim 등의 정규화 처리를 수행하지 않습니다.
     *
     * 입력값이 변경되면 이전 오류 메시지를 초기화합니다.
     *
     * @param name 변경할 입력 필드 이름
     * @param value 변경할 입력값
     */
    function handlePasswordChange(
        name: PasswordFieldName,
        value: string
    ): void {

        if (
            interactionDisabled ||
            activeRequestRef.current !== null
        ) {
            return;
        }

        setForm((previousForm) => ({
            ...previousForm,
            [name]: value,
        }));

        setFormError("");
    }

    /**
     * 비밀번호 표시 상태 변경
     *
     * 선택한 입력 필드의 표시 상태만 변경합니다.
     *
     * @param name 표시 상태를 변경할 입력 필드 이름
     */
    function handleToggleVisibility(
        name: PasswordFieldName
    ): void {

        if (
            interactionDisabled ||
            activeRequestRef.current !== null
        ) {
            return;
        }

        setVisibility((previousVisibility) => ({
            ...previousVisibility,
            [name]: !previousVisibility[name],
        }));
    }

    /**
     * 비밀번호 변경 모달 내부 상태 초기화
     *
     * - 비밀번호 입력값 초기화
     * - 비밀번호 표시 상태 초기화
     * - 오류 메시지 초기화
     *
     * 모달 종료 및 비밀번호 변경 결과 처리 과정에서
     * 공통으로 사용하는 상태 초기화 함수입니다.
     */
    function resetPasswordChangeForm(): void {

        setForm(EMPTY_PASSWORD_FORM);

        setVisibility(INITIAL_PASSWORD_VISIBILITY);

        setFormError("");
    }

    /**
     * 비밀번호 변경 모달 종료
     *
     * 요청 진행 중이거나 인증 후속 처리 중에는
     * 사용자가 모달을 종료할 수 없도록 제한합니다.
     */
    function handleClose(): void {

        if (
            interactionDisabled ||
            activeRequestRef.current !== null
        ) {
            return;
        }

        resetPasswordChangeForm();

        onClose();
    }

    /**
     * 비밀번호 변경 입력값 유효성 검사
     *
     * - 현재 비밀번호 필수 입력 여부 확인
     * - 새로운 비밀번호 필수 입력 여부 확인
     * - 공통 비밀번호 생성 정책 검사
     * - 현재 비밀번호와 동일한 비밀번호 사용 방지
     * - 새로운 비밀번호 확인 필수 입력 여부 확인
     * - 새로운 비밀번호 확인값 일치 여부 검사
     *
     * 현재 비밀번호에는 새로운 비밀번호 생성 정책을
     * 적용하지 않습니다.
     *
     * 현재 비밀번호의 실제 일치 여부는 서버에서
     * bcrypt를 이용하여 검증합니다.
     *
     * 클라이언트 유효성 검사는 사용자 편의를 위한
     * 사전 검사이며 서버의 보안 검사를 대체하지 않습니다.
     *
     * @returns 오류 메시지 또는 검증 성공 시 null
     */
    function validatePasswordChangeForm(): string | null {

        /**
         * 현재 비밀번호 필수 입력 여부 검사
         */
        if (!form.currentPassword) {
            return "현재 비밀번호를 입력해 주세요.";
        }

        /**
         * 새로운 비밀번호 필수 입력 여부 검사
         */
        if (!form.newPassword) {
            return "새로운 비밀번호를 입력해 주세요.";
        }

        /**
         * 새로운 비밀번호 생성 정책 검사
         */
        if (!validatePassword(form.newPassword)) {
            return PASSWORD_VALIDATION_MESSAGE;
        }

        /**
         * 현재 비밀번호와 동일한 비밀번호 사용 방지
         */
        if (form.currentPassword === form.newPassword) {
            return "현재 비밀번호와 다른 비밀번호를 입력해 주세요.";
        }

        /**
         * 새로운 비밀번호 확인 필수 입력 여부 검사
         */
        if (!form.confirmPassword) {
            return "새로운 비밀번호 확인을 입력해 주세요.";
        }

        /**
         * 새로운 비밀번호 확인값 일치 여부 검사
         */
        if (form.newPassword !== form.confirmPassword) {
            return "새로운 비밀번호가 일치하지 않습니다.";
        }

        /**
         * 모든 입력값 검증 완료
         */
        return null;
    }

    /**
     * 비밀번호 변경 요청 결과에 따른
     * 모달 내부 상태 처리
     *
     * 인증 상태 갱신 및 로그인 화면 이동은
     * 상위 AuthProvider에서 담당합니다.
     *
     * @param result 비밀번호 변경 요청 처리 결과
     */
    function applyPasswordChangeResult(
        result: PasswordChangeResult
    ): void {

        switch (result.type) {

            /**
             * 비밀번호 변경 성공 및 사용자 인증 실패
             *
             * 기존 비밀번호와 변경된 비밀번호가
             * 모달 내부 상태에 남아 있지 않도록 초기화합니다.
             */
            case "SUCCESS":
            case "UNAUTHORIZED":

                resetPasswordChangeForm();

                break;

            /**
             * 입력값 검증 오류 및 요청 오류
             *
             * 사용자가 입력값을 수정할 수 있도록
             * 기존 입력값은 유지하고 오류를 표시합니다.
             */
            case "VALIDATION_ERROR":
            case "REQUEST_ERROR":

                setFormError(result.message);

                break;

            /**
             * 비밀번호 변경 요청 충돌 및 결과 확인 불가
             *
             * 기존 인증 정보가 이미 변경되었을
             * 가능성이 있으므로 입력값을 초기화합니다.
             */
            case "CONFLICT":
            case "UNKNOWN_RESULT":

                resetPasswordChangeForm();

                setFormError(result.message);

                break;
        }
    }

    /**
     * 비밀번호 변경 요청
     *
     * - HTML Form 기본 제출 동작 방지
     * - 동기적 중복 요청 방지
     * - 기존 오류 메시지 초기화
     * - 비밀번호 변경 입력값 유효성 검사
     * - 상위 컴포넌트에 요청 시작 전달
     * - AbortController 및 타임아웃 설정
     * - 비밀번호 변경 API 호출
     * - 이전 요청 응답 반영 방지
     * - 요청 결과에 따른 모달 내부 상태 처리
     * - 상위 인증 컴포넌트에 요청 결과 전달
     * - 요청 타이머 및 참조 정리
     *
     * @param event Form 제출 이벤트
     */
    async function handleSubmit(
        event: FormEvent<HTMLFormElement>
    ): Promise<void> {

        event.preventDefault();

        /**
         * 비밀번호 변경 요청 진행 여부 확인
         *
         * React 상태와 동기적 요청 참조를
         * 함께 검사하여 중복 요청을 차단합니다.
         */
        if (
            interactionDisabled ||
            activeRequestRef.current !== null
        ) {
            return;
        }

        /**
         * 기존 오류 메시지 초기화
         */
        setFormError("");

        /**
         * 비밀번호 변경 입력값 유효성 검사
         */
        const validationError =
            validatePasswordChangeForm();

        if (validationError !== null) {

            setFormError(validationError);

            return;
        }

        /**
         * 비밀번호 변경 요청 관리 객체 생성
         *
         * 요청마다 독립적인 AbortController를 사용합니다.
         */
        const request: PasswordChangeRequest = {
            controller: new AbortController(),
            timeoutTimer: null,
        };

        /**
         * 현재 요청 참조 등록
         *
         * 상위 컴포넌트의 상태 변경 및 API 호출보다
         * 먼저 등록하여 동기적으로 중복 요청을 차단합니다.
         */
        activeRequestRef.current = request;

        try {

            /**
             * 비밀번호 변경 요청 시작 허용 여부 확인
             *
             * 상위 AuthProvider에서 현재 인증 상태 및
             * 전역 비밀번호 변경 요청 상태를 검사합니다.
             */
            if (!onSubmitStart()) {
                return;
            }

            /**
             * 비밀번호 변경 요청 타임아웃 설정
             *
             * 지정된 시간 내에 HTTP 요청 및 응답 본문
             * 처리가 완료되지 않으면 요청을 중단합니다.
             *
             * 요청 중단은 서버 작업 취소를 보장하지 않으므로
             * 비밀번호 변경 실패로 단정하지 않습니다.
             */
            request.timeoutTimer = setTimeout(() => {

                if (
                    activeRequestRef.current !== request
                ) {
                    return;
                }

                request.controller.abort();

            }, PASSWORD_CHANGE_REQUEST_TIMEOUT_MS);

            /**
             * 비밀번호 변경 API 요청
             *
             * 요청 진행 중에는 비밀번호 표시 상태를
             * 초기화하여 모든 비밀번호를 숨깁니다.
             */
            setVisibility(INITIAL_PASSWORD_VISIBILITY);

            const result = await requestPasswordChange(
                form.currentPassword,
                form.newPassword,
                request.controller.signal,
                authenticationType
            );

            /**
             * API 요청 타이머 정리
             *
             * API 응답 처리가 완료되었으므로
             * 인증 후속 처리에는 요청 타임아웃을 적용하지 않습니다.
             */
            clearPasswordChangeRequestTimer(request);

            /**
             * 현재 요청 동일성 확인
             *
             * 컴포넌트가 종료되었거나 요청 참조가
             * 변경된 경우 이전 응답을 반영하지 않습니다.
             */
            if (
                activeRequestRef.current !== request
            ) {
                return;
            }

            /**
             * 비밀번호 변경 요청 결과에 따른
             * 모달 내부 상태 처리
             */
            applyPasswordChangeResult(result);

            /**
             * 상위 인증 컴포넌트에 요청 결과 전달
             *
             * 비밀번호 입력값은 전달하지 않으며
             * 요청 결과 유형과 메시지만 전달합니다.
             *
             * AuthProvider에서는 인증 상태 갱신,
             * 완료 모달 표시, 로그인 화면 이동 및
             * 전역 요청 상태 해제를 처리합니다.
             */
            await onSubmitResult(result);

        } catch {

            /**
             * 비밀번호 변경 요청 시작 또는
             * 인증 후속 처리 과정에서 발생한 예외 처리
             *
             * API 요청 오류는 requestPasswordChange에서
             * 별도로 처리하므로 여기에서 발생한 오류를
             * 비밀번호 변경 실패로 다시 분류하지 않습니다.
             */
            if (
                activeRequestRef.current !== request
            ) {
                return;
            }

            resetPasswordChangeForm();

            setResultHandlingFailed(true);

            setFormError(
                PASSWORD_CHANGE_RESULT_HANDLING_ERROR_MESSAGE
            );

        } finally {

            /**
             * 요청 타이머 정리
             *
             * 정상 응답, 요청 시작 거부 및 예외 발생 등
             * 모든 종료 경로에서 타이머를 정리합니다.
             */
            clearPasswordChangeRequestTimer(request);

            /**
             * 현재 요청 참조 정리
             *
             * 이전 요청의 finally 블록이 새로운 요청의
             * 참조를 제거하지 않도록 동일성을 검사합니다.
             */
            if (
                activeRequestRef.current === request
            ) {

                activeRequestRef.current = null;
            }
        }
    }

    /**
     * 모달 키보드 이벤트 처리
     *
     * - ESC 키를 통한 모달 종료
     * - Tab 및 Shift+Tab 포커스 순환
     * - 요청 진행 중 모달 외부 포커스 이동 방지
     *
     * 배경 화면의 전체 조작 차단은
     * 상위 컴포넌트의 inert 속성과 함께 처리합니다.
     *
     * @param event 모달 키보드 이벤트
     */
    function handleModalKeyDown(
        event: KeyboardEvent<HTMLDivElement>
    ): void {

        /**
         * ESC 키를 통한 모달 종료
         */
        if (event.key === "Escape") {

            event.preventDefault();

            event.stopPropagation();

            handleClose();

            return;
        }

        /**
         * Tab 키 이외의 이벤트는 별도로 처리하지 않습니다.
         */
        if (event.key !== "Tab") {
            return;
        }

        /**
         * 모달 요소 확인
         */
        const modal = modalRef.current;

        if (!modal) {
            return;
        }

        /**
         * 포커스 이동이 가능한 모달 내부 요소 조회
         *
         * 비활성화된 입력 필드 및 버튼은 제외합니다.
         */
        const focusableElements = Array.from(
            modal.querySelectorAll<HTMLElement>(
                'button:not([disabled]), input:not([disabled])'
            )
        ).filter((element) =>
            element.tabIndex >= 0 &&
            element.getClientRects().length > 0
        );

        /**
         * 포커스 이동이 가능한 요소가 없는 경우
         *
         * 요청 진행 중 모든 입력 필드와 버튼이
         * 비활성화된 상태가 해당합니다.
         */
        if (focusableElements.length === 0) {

            event.preventDefault();

            modal.focus();

            return;
        }

        const firstElement = focusableElements[0];

        const lastElement =
            focusableElements[focusableElements.length - 1];

        const activeElement = document.activeElement;

        /**
         * 현재 포커스가 모달 자체 또는
         * 포커스 순환 대상 외부에 존재하는 경우
         */
        if (
            !focusableElements.some(
                (element) => element === activeElement
            )
        ) {

            event.preventDefault();

            if (event.shiftKey) {
                lastElement.focus();
            } else {
                firstElement.focus();
            }

            return;
        }

        /**
         * Shift+Tab 포커스 순환
         *
         * 첫 번째 요소에서 이전 요소로 이동하는 경우
         * 마지막 요소로 포커스를 이동합니다.
         */
        if (
            event.shiftKey &&
            activeElement === firstElement
        ) {

            event.preventDefault();

            lastElement.focus();

            return;
        }

        /**
         * Tab 포커스 순환
         *
         * 마지막 요소에서 다음 요소로 이동하는 경우
         * 첫 번째 요소로 포커스를 이동합니다.
         */
        if (
            !event.shiftKey &&
            activeElement === lastElement
        ) {

            event.preventDefault();

            firstElement.focus();
        }
    }

    return (
        <div className="modal-overlay">

            <div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descriptionId}
                aria-busy={submitting}
                tabIndex={-1}
                onKeyDown={handleModalKeyDown}
                className="modal-container max-w-lg"
            >

                {/* 모달 제목 및 닫기 버튼 */}
                <div className="flex items-center justify-between border-b border-slate-200 pb-4">

                    <h2
                        id={titleId}
                        className="text-xl font-semibold text-slate-900"
                    >
                        {authenticationType === "PASSWORD_CHANGE_REQUIRED"
                            ? "초기화 비밀번호 변경"
                            : "비밀번호 변경"}
                    </h2>

                    <button
                        type="button"
                        disabled={interactionDisabled}
                        aria-label="비밀번호 변경 창 닫기"
                        onClick={handleClose}
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                            className="h-5 w-5"
                            aria-hidden="true"
                        >
                            <path d="m6 6 12 12M18 6 6 18" />
                        </svg>
                    </button>

                </div>

                {/* 비밀번호 변경 입력 Form */}
                <form
                    noValidate
                    onSubmit={handleSubmit}
                    className="mt-5 space-y-5"
                >

                    {/* 입력 안내 */}
                    <p
                        id={descriptionId}
                        className="text-sm text-slate-500"
                    >
                        {authenticationType === "PASSWORD_CHANGE_REQUIRED"
                            ? "비밀번호가 초기화되었습니다. ERP를 이용하려면 새로운 비밀번호로 변경해야 합니다."
                            : "현재 비밀번호와 새로운 비밀번호를 입력해 주세요."}
                    </p>

                    {/* 현재 비밀번호 */}
                    <PasswordInput
                        id={currentPasswordId}
                        label="현재 비밀번호"
                        name="currentPassword"
                        value={
                            authenticationInvalidated
                                ? ""
                                : form.currentPassword
                        }
                        visible={
                            !interactionDisabled &&
                            visibility.currentPassword
                        }
                        disabled={interactionDisabled}
                        autoComplete="current-password"
                        onChange={handlePasswordChange}
                        onToggleVisibility={
                            handleToggleVisibility
                        }
                    />

                    {/* 새로운 비밀번호 */}
                    <div className="space-y-2">

                        <PasswordInput
                            id={newPasswordId}
                            label="새로운 비밀번호"
                            name="newPassword"
                            value={
                                authenticationInvalidated
                                    ? ""
                                    : form.newPassword
                            }
                            visible={
                                !interactionDisabled &&
                                visibility.newPassword
                            }
                            disabled={interactionDisabled}
                            autoComplete="new-password"
                            maxLength={PASSWORD_MAX_LENGTH}
                            onChange={handlePasswordChange}
                            onToggleVisibility={
                                handleToggleVisibility
                            }
                        />

                        {/* 공통 비밀번호 생성 정책 */}
                        <p className="text-xs leading-relaxed text-slate-500">
                            {PASSWORD_VALIDATION_MESSAGE}
                        </p>

                    </div>

                    {/* 새로운 비밀번호 확인 */}
                    <PasswordInput
                        id={confirmPasswordId}
                        label="새로운 비밀번호 확인"
                        name="confirmPassword"
                        value={
                            authenticationInvalidated
                                ? ""
                                : form.confirmPassword
                        }
                        visible={
                            !interactionDisabled &&
                            visibility.confirmPassword
                        }
                        disabled={interactionDisabled}
                        autoComplete="new-password"
                        maxLength={PASSWORD_MAX_LENGTH}
                        onChange={handlePasswordChange}
                        onToggleVisibility={
                            handleToggleVisibility
                        }
                    />

                    {/* 비밀번호 변경 안내 */}
                    <div className="flex items-start gap-3 rounded-lg bg-slate-50 p-4">

                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.8}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="mt-0.5 h-5 w-5 shrink-0 text-slate-500"
                            aria-hidden="true"
                        >
                            <circle
                                cx="12"
                                cy="12"
                                r="9"
                            />

                            <path d="M12 11v5" />

                            <path d="M12 8h.01" />
                        </svg>

                        <p className="text-sm leading-relaxed text-slate-600">
                            비밀번호 변경 시 모든 로그인 세션이
                            종료되며, 변경된 비밀번호로 다시
                            로그인해야 합니다.
                        </p>

                    </div>

                    {/* 비밀번호 변경 오류 메시지 */}
                    {formError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-600"
                        >
                            {formError}
                        </div>
                    )}

                    {/* 하단 버튼 영역 */}
                    <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">

                        <Button
                            type="button"
                            disabled={interactionDisabled}
                            onClick={handleClose}
                            variant="secondary" className="disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {authenticationType === "PASSWORD_CHANGE_REQUIRED"
                                ? "로그아웃"
                                : "취소"}
                        </Button>

                        <Button
                            type="submit"
                            disabled={interactionDisabled}
                            variant="primary" className="disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {submitting
                                ? "변경 중..."
                                : "비밀번호 변경"}
                        </Button>

                    </div>

                </form>

            </div>

        </div>
    );
}
