"use client";

import { useState, useRef, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import Script from "next/script";
import TermsAgreement, { type ConsentState } from "./TermsAgreement";
import {
    CONSENT_TYPE,
    CONSENT_VERSION,
    CONSENT_REQUIRED,
} from "@/features/terms/constants";

import {
    LOGIN_ID_MIN_LENGTH,
    LOGIN_ID_MAX_LENGTH,
    LOGIN_ID_VALIDATION_MESSAGE,
    PASSWORD_MIN_LENGTH,
    PASSWORD_MAX_LENGTH,
    PASSWORD_VALIDATION_MESSAGE,
    sanitizeLoginId,
    validateLoginId,
    validatePassword,
} from "@/features/auth/validation";

/**
 * 회원가입 정보 입력 컴포넌트 Props
 */
interface RegisterFormProps {
    employeeNumber: string;
    employeeName: string;
    birthDate: string;
    departmentName: string;
    mobilePhone: string;
}

/**
 * 주소 검색 결과 타입
 */
interface PostcodeResult {
    zonecode: string;
    address: string;
}

/**
 * 주소 검색 API 타입
 */
interface PostcodeWindow extends Window {
    daum?: {
        Postcode: new (options: {
            oncomplete: (data: PostcodeResult) => void;
        }) => {
            open: () => void;
        };
    };
}

/**
 * 회원가입 정보 입력 화면
 *
 * - 본인인증을 완료한 사원 정보 표시
 * - 사원 기본정보 입력
 * - 이메일 및 주소 필수 입력
 * - 로그인 ID 및 비밀번호 입력
 * - 로그인 ID 중복 확인
 * - 비밀번호 실시간 일치 여부 확인
 * - 필수 약관 및 선택 알림 수신 동의 상태 관리
 * - 회원가입 입력 정보 유효성 검사
 * - 회원가입 버튼 활성화 조건 관리
 * - 회원가입 API 호출
 * - 회원가입 완료 화면 이동
 */
export default function RegisterForm({
                                         employeeNumber,
                                         employeeName,
                                         birthDate,
                                         departmentName,
                                         mobilePhone,
                                     }: RegisterFormProps) {
    const router = useRouter();

    const [loginId, setLoginId] = useState("");
    const [password, setPassword] = useState("");
    const [passwordConfirm, setPasswordConfirm] = useState("");

    /**
     * 약관 동의 상태
     *
     * - ERP 시스템 이용약관
     * - 개인정보 수집 및 이용 동의
     * - SMS 수신 동의
     * - 이메일 수신 동의
     */
    const [consents, setConsents] = useState<ConsentState>({
        [CONSENT_TYPE.TERMS]: false,
        [CONSENT_TYPE.PRIVACY]: false,
        [CONSENT_TYPE.NOTIFICATION_SMS]: false,
        [CONSENT_TYPE.NOTIFICATION_EMAIL]: false,
    });

    /**
     * 주소 검색 요청 구분
     *
     * - 이전 주소 검색 결과 반영 방지
     */
    const addressSearchVersion = useRef(0);

    /**
     * 사원 기본정보 상태
     *
     * - 이메일 및 주소는 필수 입력
     * - 본인인증 정보는 수정하지 않음
     */
    const [personalEmail, setPersonalEmail] = useState("");
    const [postalCode, setPostalCode] = useState("");
    const [address, setAddress] = useState("");
    const [addressDetail, setAddressDetail] = useState("");

    /**
     * 아이디 중복 확인 상태
     */
    const [checkedLoginId, setCheckedLoginId] = useState("");
    const [loginIdMessage, setLoginIdMessage] = useState("");
    const [isLoginIdAvailable, setIsLoginIdAvailable] =
        useState(false);
    const [isCheckingLoginId, setIsCheckingLoginId] =
        useState(false);

    /**
     * 주소 검색 API 로딩 상태
     */
    const [isPostcodeReady, setIsPostcodeReady] =
        useState(false);

    const [errorMessage, setErrorMessage] = useState("");
    const [isLoading, setIsLoading] = useState(false);

    /**
     * 비밀번호 일치 여부
     */
    const isPasswordMatched =
        passwordConfirm.length > 0 &&
        password === passwordConfirm;

    /**
     * 로그인 ID 유효성 및 중복 확인 여부
     */
    const isLoginIdValid =
        validateLoginId(loginId) &&
        isLoginIdAvailable &&
        checkedLoginId === loginId;

    /**
     * 비밀번호 유효성 검사
     *
     * - 8~20자
     * - 영문, 숫자, 특수문자 포함
     */
    const isPasswordValid =
        validatePassword(password);

    /**
     * 이메일 유효성 검사
     */
    const isEmailValid =
        personalEmail.trim().length > 0 &&
        personalEmail.trim().length <= 255 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
            personalEmail.trim()
        );

    /**
     * 주소 입력 유효성 검사
     *
     * - 우편번호 5자리
     * - 기본 주소 필수
     * - 상세 주소 필수
     */
    const isAddressValid =
        /^\d{5}$/.test(postalCode.trim()) &&
        address.trim().length > 0 &&
        address.trim().length <= 255 &&
        addressDetail.trim().length > 0 &&
        addressDetail.trim().length <= 255;

    /**
     * 필수 약관 동의 여부
     *
     * - 선택 알림 수신 동의는 회원가입 조건에서 제외
     */
    const isRequiredConsentsAgreed =
        Object.values(CONSENT_TYPE).every(
            (type) =>
                !CONSENT_REQUIRED[type] || consents[type]
        );

    /**
     * 회원가입 가능 여부
     *
     * - 사원 기본정보 입력 완료
     * - 로그인 ID 중복 확인 완료
     * - 비밀번호 유효성 및 일치 여부 확인
     * - 필수 약관 동의 완료
     * - 중복 확인 및 회원가입 처리 중에는 비활성화
     */
    const canRegister =
        isEmailValid &&
        isAddressValid &&
        isLoginIdValid &&
        isPasswordValid &&
        isPasswordMatched &&
        isRequiredConsentsAgreed &&
        !isLoading &&
        !isCheckingLoginId;

    /**
     * 로그인 ID 입력 변경 처리
     *
     * - 영문 대문자를 소문자로 변환
     * - 영문 소문자 및 숫자 이외의 문자 제거
     * - 아이디 변경 시 기존 중복 확인 결과 초기화
     */
    function handleLoginIdChange(value: string) {
        const sanitizedLoginId = sanitizeLoginId(value);

        if (sanitizedLoginId === loginId) return;

        setLoginId(sanitizedLoginId);
        setCheckedLoginId("");
        setLoginIdMessage("");
        setIsLoginIdAvailable(false);
    }

    /**
     * 로그인 ID 중복 확인
     */
    async function handleCheckLoginId() {
        if (isCheckingLoginId || isLoading) return;

        const normalizedLoginId = loginId;

        setCheckedLoginId("");
        setLoginIdMessage("");
        setIsLoginIdAvailable(false);
        setErrorMessage("");

        /**
         * 로그인 ID 유효성 검사
         */
        if (!validateLoginId(normalizedLoginId)) {
            setLoginIdMessage(LOGIN_ID_VALIDATION_MESSAGE);
            return;
        }

        setIsCheckingLoginId(true);

        try {
            /**
             * 로그인 ID 중복 확인 API 호출
             */
            const response = await fetch(
                "/api/auth/register/check-id",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    credentials: "same-origin",
                    body: JSON.stringify({
                        loginId: normalizedLoginId,
                    }),
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                setLoginIdMessage(
                    result.message ||
                    "아이디 중복 확인 중 오류가 발생했습니다."
                );
                return;
            }

            /**
             * 아이디 중복 확인 결과 반영
             */
            const available =
                result.data?.available === true;

            setIsLoginIdAvailable(available);
            setLoginIdMessage(result.message);

            if (available) {
                setCheckedLoginId(normalizedLoginId);
            }

        } catch {
            setLoginIdMessage(
                "서버에 연결할 수 없습니다."
            );
        } finally {
            setIsCheckingLoginId(false);
        }
    }

    /**
     * 주소 검색 처리
     *
     * - 우편번호 검색 팝업 호출
     * - 선택한 우편번호 및 기본 주소 반영
     * - 알림 수신 동의 여부와 관계없이 사용 가능
     */
    function handleSearchAddress() {
        if (isLoading) return;

        const searchVersion = ++addressSearchVersion.current;

        const postcodeWindow = window as PostcodeWindow;

        if (!postcodeWindow.daum?.Postcode) {
            setErrorMessage(
                "주소 검색 서비스를 불러올 수 없습니다."
            );
            return;
        }

        setErrorMessage("");

        new postcodeWindow.daum.Postcode({
            oncomplete: (data) => {
                // 이전 주소 검색 결과 반영 방지
                if (
                    searchVersion !== addressSearchVersion.current
                ) {
                    return;
                }

                setPostalCode(data.zonecode);
                setAddress(data.address);
                setAddressDetail("");

                document
                    .getElementById("addressDetail")
                    ?.focus();
            },
        }).open();
    }

    /**
     * 주소 입력 초기화
     *
     * - 우편번호 및 기본 주소 초기화
     * - 상세 주소 초기화
     * - 이전 주소 검색 결과 반영 방지
     */
    function handleClearAddress() {
        addressSearchVersion.current++;

        setPostalCode("");
        setAddress("");
        setAddressDetail("");
    }

    /**
     * 약관 동의 변경 처리
     *
     * - 약관 동의 상태만 변경
     * - 알림 수신 동의 해제 시에도 사원 기본정보 유지
     */
    function handleConsentChange(
        nextConsents: ConsentState
    ) {
        setConsents(nextConsents);
    }

    /**
     * 회원가입 처리
     */
    async function handleRegister(
        event: SubmitEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (isLoading || isCheckingLoginId) return;

        setErrorMessage("");

        /**
         * 이메일 정규화 및 유효성 검사
         */
        const normalizedPersonalEmail =
            personalEmail.trim();

        if (!normalizedPersonalEmail) {
            setErrorMessage(
                "이메일을 입력해 주세요."
            );
            return;
        }

        if (!isEmailValid) {
            setErrorMessage(
                "유효하지 않은 이메일입니다."
            );
            return;
        }

        /**
         * 주소 입력 정보 정규화
         */
        const normalizedPostalCode =
            postalCode.trim();

        const normalizedAddress =
            address.trim();

        const normalizedAddressDetail =
            addressDetail.trim();

        /**
         * 우편번호 유효성 검사
         */
        if (
            !normalizedPostalCode ||
            !/^\d{5}$/.test(normalizedPostalCode)
        ) {
            setErrorMessage(
                "주소 검색을 진행해 주세요."
            );
            return;
        }

        /**
         * 기본 주소 유효성 검사
         */
        if (!normalizedAddress) {
            setErrorMessage(
                "기본 주소를 입력해 주세요."
            );
            return;
        }

        if (normalizedAddress.length > 255) {
            setErrorMessage(
                "기본 주소가 너무 깁니다."
            );
            return;
        }

        /**
         * 상세 주소 유효성 검사
         */
        if (!normalizedAddressDetail) {
            setErrorMessage(
                "상세 주소를 입력해 주세요."
            );
            return;
        }

        if (normalizedAddressDetail.length > 255) {
            setErrorMessage(
                "상세 주소가 너무 깁니다."
            );
            return;
        }

        /**
         * 로그인 ID 유효성 검사
         */
        const normalizedLoginId = loginId;

        if (!validateLoginId(normalizedLoginId)) {
            setErrorMessage(LOGIN_ID_VALIDATION_MESSAGE);
            return;
        }

        /**
         * 로그인 ID 중복 확인 여부 검사
         */
        if (
            !isLoginIdAvailable ||
            checkedLoginId !== normalizedLoginId
        ) {
            setErrorMessage(
                "아이디 중복 확인을 진행해 주세요."
            );
            return;
        }

        /**
         * 비밀번호 유효성 검사
         */
        if (!isPasswordValid) {
            setErrorMessage(PASSWORD_VALIDATION_MESSAGE);
            return;
        }

        /**
         * 비밀번호 확인
         */
        if (!isPasswordMatched) {
            setErrorMessage(
                "비밀번호가 일치하지 않습니다."
            );
            return;
        }

        /**
         * 필수 약관 동의 확인
         *
         * - SMS 및 이메일 수신 동의는 선택 사항
         */
        if (!isRequiredConsentsAgreed) {
            setErrorMessage(
                "필수 약관에 모두 동의해 주세요."
            );
            return;
        }

        addressSearchVersion.current++;
        setIsLoading(true);

        try {
            /**
             * 회원가입 API 호출
             *
             * - 사원 ID 및 사번은 요청 데이터에 포함하지 않음
             * - 휴대전화 번호는 요청 데이터에 포함하지 않음
             * - 서버에서 최초 로그인 JWT 및 본인인증 세션 검증
             * - 필수 사원 기본정보 전송
             * - 약관별 동의 여부 및 버전 전송
             */
            const response = await fetch(
                "/api/auth/register",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    credentials: "same-origin",
                    body: JSON.stringify({
                        loginId: normalizedLoginId,
                        password,
                        passwordConfirm,

                        /**
                         * 필수 사원 기본정보
                         */
                        personalEmail: normalizedPersonalEmail,
                        postalCode: normalizedPostalCode,
                        address: normalizedAddress,
                        addressDetail: normalizedAddressDetail,

                        /**
                         * 약관별 동의 여부 및 버전
                         *
                         * - 미동의 선택 항목도 포함
                         * - 화면 표시용 알림 수신 동의 상태는 제외
                         */
                        consents: Object.values(
                            CONSENT_TYPE
                        ).map((type) => ({
                            consentType: type,
                            consentVersion:
                                CONSENT_VERSION[type],
                            agreed: consents[type],
                        })),
                    }),
                }
            );

            const result = await response.json();

            /**
             * 회원가입 실패 처리
             */
            if (!response.ok || !result.success) {
                setErrorMessage(
                    result.message ||
                    "회원가입 처리 중 오류가 발생했습니다."
                );

                /**
                 * 중복 계정 발생 시 아이디 재확인
                 */
                if (response.status === 409) {
                    setCheckedLoginId("");
                    setIsLoginIdAvailable(false);
                    setLoginIdMessage(result.message);
                }

                return;
            }

            /**
             * 회원가입 완료 화면 이동
             */
            router.replace("/register/complete");
            router.refresh();

        } catch {
            setErrorMessage(
                "서버에 연결할 수 없습니다."
            );
        } finally {
            setIsLoading(false);
        }
    }

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8">

            {/* 주소 검색 API 스크립트 */}
            <Script
                src="https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js"
                strategy="afterInteractive"
                onReady={() => setIsPostcodeReady(true)}
                onError={() => setIsPostcodeReady(false)}
            />

            <div className="w-full max-w-2xl rounded-xl bg-white p-10 shadow-lg">

                {/* 화면 제목 */}
                <div className="mb-8 text-center">
                    <h1 className="text-3xl font-bold text-slate-900">
                        ERP SYSTEM
                    </h1>

                    <p className="mt-2 text-sm text-slate-500">
                        사내 통합관리 시스템
                    </p>
                </div>

                {/* 회원가입 진행 단계 */}
                <div className="mb-8 flex items-center justify-between">
                    <div className="flex flex-col items-center">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
                            ✓
                        </div>

                        <span className="mt-2 text-xs text-slate-500">
                            본인인증
                        </span>
                    </div>

                    <div className="mx-3 mb-6 h-px flex-1 bg-blue-600" />

                    <div className="flex flex-col items-center">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
                            2
                        </div>

                        <span className="mt-2 text-xs font-medium text-blue-600">
                            정보 입력
                        </span>
                    </div>

                    <div className="mx-3 mb-6 h-px flex-1 bg-slate-200" />

                    <div className="flex flex-col items-center">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-500">
                            3
                        </div>

                        <span className="mt-2 text-xs text-slate-500">
                            가입 완료
                        </span>
                    </div>
                </div>

                {/* 회원가입 안내 */}
                <div className="mb-6 text-center">
                    <h2 className="text-xl font-semibold text-slate-900">
                        회원가입 정보 입력
                    </h2>

                    <p className="mt-2 text-sm text-slate-500">
                        사원 정보를 확인하고 회원가입 정보를 입력해 주세요.
                    </p>
                </div>

                <form
                    onSubmit={handleRegister}
                    className="space-y-6"
                >

                    {/* 사원 기본정보 */}
                    <section className="space-y-5">

                        <h3 className="border-b border-slate-200 pb-3 font-semibold text-slate-800">
                            사원 기본정보
                        </h3>

                        {/* 본인인증 완료 사원 정보 */}
                        <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">

                            <div className="grid grid-cols-2 gap-4">

                                {/* 사번 */}
                                <div>
                                    <label
                                        htmlFor="employeeNumber"
                                        className="mb-2 block text-sm font-medium text-slate-700"
                                    >
                                        사번
                                    </label>

                                    <input
                                        id="employeeNumber"
                                        type="text"
                                        value={employeeNumber}
                                        readOnly
                                        className="w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
                                    />
                                </div>

                                {/* 성명 */}
                                <div>
                                    <label
                                        htmlFor="employeeName"
                                        className="mb-2 block text-sm font-medium text-slate-700"
                                    >
                                        성명
                                    </label>

                                    <input
                                        id="employeeName"
                                        type="text"
                                        value={employeeName}
                                        readOnly
                                        className="w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
                                    />
                                </div>

                                {/* 생년월일 */}
                                <div>
                                    <label
                                        htmlFor="birthDate"
                                        className="mb-2 block text-sm font-medium text-slate-700"
                                    >
                                        생년월일
                                    </label>

                                    <input
                                        id="birthDate"
                                        type="text"
                                        value={birthDate}
                                        readOnly
                                        className="w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
                                    />
                                </div>

                                {/* 소속 부서 */}
                                <div>
                                    <label
                                        htmlFor="departmentName"
                                        className="mb-2 block text-sm font-medium text-slate-700"
                                    >
                                        소속 부서
                                    </label>

                                    <input
                                        id="departmentName"
                                        type="text"
                                        value={departmentName}
                                        readOnly
                                        className="w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
                                    />
                                </div>
                            </div>

                            {/* 휴대전화 번호 */}
                            <div>
                                <label
                                    htmlFor="mobilePhone"
                                    className="mb-2 block text-sm font-medium text-slate-700"
                                >
                                    휴대전화 번호
                                </label>

                                <input
                                    id="mobilePhone"
                                    type="tel"
                                    value={mobilePhone}
                                    readOnly
                                    className="w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
                                />
                            </div>

                            <p className="text-xs text-green-600">
                                본인인증이 완료된 사원 정보입니다.
                            </p>

                            <p className="text-xs text-slate-500">
                                사원 정보 변경은 인사 담당자에게 문의해 주세요.
                            </p>
                        </div>

                        {/* 이메일 */}
                        <div>
                            <label
                                htmlFor="personalEmail"
                                className="mb-2 block text-sm font-medium text-slate-700"
                            >
                                이메일
                                <span className="ml-1 text-red-500">
                                    *
                                </span>
                            </label>

                            <input
                                id="personalEmail"
                                type="email"
                                autoComplete="email"
                                value={personalEmail}
                                onChange={(event) =>
                                    setPersonalEmail(
                                        event.target.value
                                    )
                                }
                                placeholder="example@email.com"
                                maxLength={255}
                                required
                                disabled={isLoading}
                                className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500"
                            />
                        </div>

                        {/* 주소 */}
                        <div className="space-y-3">

                            <label
                                htmlFor="postalCode"
                                className="block text-sm font-medium text-slate-700"
                            >
                                주소
                                <span className="ml-1 text-red-500">
                                    *
                                </span>
                            </label>

                            {/* 우편번호 검색 */}
                            <div className="flex gap-2">
                                <input
                                    id="postalCode"
                                    type="text"
                                    autoComplete="postal-code"
                                    value={postalCode}
                                    placeholder="우편번호"
                                    readOnly
                                    aria-required="true"
                                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
                                />

                                <button
                                    type="button"
                                    onClick={handleSearchAddress}
                                    disabled={
                                        isLoading ||
                                        !isPostcodeReady
                                    }
                                    className="shrink-0 rounded-lg border border-blue-600 px-4 text-sm font-medium text-blue-600 transition hover:bg-blue-50 disabled:opacity-50"
                                >
                                    주소 검색
                                </button>
                            </div>

                            {/* 기본 주소 */}
                            <input
                                id="address"
                                aria-label="기본 주소"
                                type="text"
                                autoComplete="address-line1"
                                value={address}
                                placeholder="기본 주소"
                                readOnly
                                aria-required="true"
                                className="w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
                            />

                            {/* 상세 주소 */}
                            <input
                                id="addressDetail"
                                aria-label="상세 주소"
                                type="text"
                                autoComplete="address-line2"
                                value={addressDetail}
                                onChange={(event) =>
                                    setAddressDetail(
                                        event.target.value
                                    )
                                }
                                placeholder="상세 주소를 입력하세요"
                                maxLength={255}
                                required
                                disabled={
                                    isLoading || !address
                                }
                                className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500 disabled:bg-slate-50"
                            />

                            {address && (
                                <button
                                    type="button"
                                    onClick={handleClearAddress}
                                    disabled={isLoading}
                                    className="text-xs text-slate-500 underline hover:text-slate-700"
                                >
                                    주소 입력 초기화
                                </button>
                            )}
                        </div>
                    </section>

                    {/* 계정 정보 */}
                    <section className="space-y-5">

                        <h3 className="border-b border-slate-200 pb-3 font-semibold text-slate-800">
                            계정 정보
                        </h3>

                        {/* 로그인 아이디 */}
                        <div>
                            <label
                                htmlFor="loginId"
                                className="mb-2 block text-sm font-medium text-slate-700"
                            >
                                아이디
                                <span className="ml-1 text-red-500">
                                    *
                                </span>
                            </label>

                            <div className="flex gap-2">
                                <input
                                    id="loginId"
                                    type="text"
                                    autoComplete="username"
                                    value={loginId}
                                    onChange={(event) =>
                                        handleLoginIdChange(
                                            event.target.value
                                        )
                                    }
                                    placeholder="아이디를 입력하세요"
                                    minLength={LOGIN_ID_MIN_LENGTH}
                                    maxLength={LOGIN_ID_MAX_LENGTH}
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    required
                                    disabled={
                                        isLoading ||
                                        isCheckingLoginId
                                    }
                                    className="min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500"
                                />

                                <button
                                    type="button"
                                    onClick={handleCheckLoginId}
                                    disabled={
                                        isLoading ||
                                        isCheckingLoginId
                                    }
                                    className="shrink-0 rounded-lg border border-blue-600 px-4 text-sm font-medium text-blue-600 transition hover:bg-blue-50 disabled:opacity-50"
                                >
                                    {isCheckingLoginId
                                        ? "확인 중..."
                                        : "중복 확인"}
                                </button>
                            </div>
                                <p className="mt-2 text-xs text-slate-500">
                                    {LOGIN_ID_VALIDATION_MESSAGE}
                                </p>
                            {loginIdMessage && (
                                <p
                                    aria-live="polite"
                                    className={`mt-2 text-xs ${
                                        isLoginIdAvailable
                                            ? "text-green-600"
                                            : "text-red-600"
                                    }`}
                                >
                                    {loginIdMessage}
                                </p>
                            )}
                        </div>

                        {/* 비밀번호 */}
                        <div>
                            <label
                                htmlFor="password"
                                className="mb-2 block text-sm font-medium text-slate-700"
                            >
                                비밀번호
                                <span className="ml-1 text-red-500">
                                    *
                                </span>
                            </label>

                            <input
                                id="password"
                                type="password"
                                autoComplete="new-password"
                                value={password}
                                onChange={(event) =>
                                    setPassword(event.target.value)
                                }
                                placeholder="비밀번호를 입력하세요"
                                minLength={PASSWORD_MIN_LENGTH}
                                maxLength={PASSWORD_MAX_LENGTH}
                                required
                                disabled={isLoading}
                                className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500"
                            />

                            <p className="mt-2 text-xs text-slate-500">
                                {PASSWORD_VALIDATION_MESSAGE}
                            </p>
                        </div>

                        {/* 비밀번호 확인 */}
                        <div>
                            <label
                                htmlFor="passwordConfirm"
                                className="mb-2 block text-sm font-medium text-slate-700"
                            >
                                비밀번호 확인
                                <span className="ml-1 text-red-500">
                                    *
                                </span>
                            </label>

                            <input
                                id="passwordConfirm"
                                type="password"
                                autoComplete="new-password"
                                value={passwordConfirm}
                                onChange={(event) =>
                                    setPasswordConfirm(
                                        event.target.value
                                    )
                                }
                                placeholder="비밀번호를 다시 입력하세요"
                                maxLength={PASSWORD_MAX_LENGTH}
                                required
                                disabled={isLoading}
                                className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500"
                            />

                            {passwordConfirm && (
                                <p
                                    aria-live="polite"
                                    className={`mt-2 text-xs ${
                                        isPasswordMatched
                                            ? "text-green-600"
                                            : "text-red-600"
                                    }`}
                                >
                                    {isPasswordMatched
                                        ? "비밀번호가 일치합니다."
                                        : "비밀번호가 일치하지 않습니다."}
                                </p>
                            )}
                        </div>
                    </section>

                    {/* 약관 동의 */}
                    <TermsAgreement
                        consents={consents}
                        onChange={handleConsentChange}
                        disabled={isLoading}
                    />

                    {/* 오류 메시지 */}
                    {errorMessage && (
                        <p
                            role="alert"
                            className="text-sm text-red-600"
                        >
                            {errorMessage}
                        </p>
                    )}

                    {/* 회원가입 버튼 */}
                    <button
                        type="submit"
                        disabled={!canRegister}
                        className="w-full rounded-lg bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {isLoading
                            ? "회원가입 처리 중..."
                            : "회원가입"}
                    </button>
                </form>
            </div>
        </div>
    );
}