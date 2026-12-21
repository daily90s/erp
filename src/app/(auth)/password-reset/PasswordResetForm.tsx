"use client";

import {
    useEffect,
    useRef,
    useState,
    type SubmitEvent,
} from "react";
import Link from "next/link";
import * as PortOne from "@portone/browser-sdk/v2";
import {
    normalizeLoginId,
    validateLoginId,
    validatePassword,
    LOGIN_ID_VALIDATION_MESSAGE,
    PASSWORD_VALIDATION_MESSAGE,
} from "@/lib/validation";

/**
 * 비밀번호 찾기 진행 단계
 *
 * - LOGIN_ID: 로그인 ID 입력
 * - IDENTITY: 휴대전화 본인인증
 * - PASSWORD: 새 비밀번호 입력
 * - COMPLETE: 비밀번호 재설정 완료
 * - UNKNOWN_RESULT: 비밀번호 재설정 결과 확인 불가
 */
type PasswordResetStep =
    | "LOGIN_ID"
    | "IDENTITY"
    | "PASSWORD"
    | "COMPLETE"
    | "UNKNOWN_RESULT";

/**
 * 비밀번호 찾기 화면 진행 단계 표시 정보
 */
const RESET_STEPS = [
    {
        key: "LOGIN_ID",
        label: "아이디 입력",
    },
    {
        key: "IDENTITY",
        label: "본인인증",
    },
    {
        key: "PASSWORD",
        label: "비밀번호 재설정",
    },
    {
        key: "COMPLETE",
        label: "완료",
    },
] as const;

/**
 * 비밀번호 찾기 API 공통 경로
 */
const PASSWORD_RESET_API = "/api/auth/password-reset";

/**
 * API 요청 제한시간 (30초)
 *
 * - 포트원 인증창의 이용 시간에는 적용하지 않음
 * - ERP 서버 API 요청에만 적용
 */
const API_REQUEST_TIMEOUT_MS = 30_000;

/**
 * API 응답 객체 유효성 확인
 */
function isRecord(
    value: unknown
): value is Record<string, unknown> {
    return (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
    );
}

/**
 * API 응답 메시지 조회
 *
 * - 정상적인 문자열 메시지만 사용
 * - 응답 메시지가 없는 경우 기본 메시지 사용
 */
function getResponseMessage(
    result: unknown,
    fallback: string
): string {
    if (
        isRecord(result) &&
        typeof result.message === "string" &&
        result.message.trim()
    ) {
        return result.message;
    }

    return fallback;
}

/**
 * API 응답의 성공 여부 확인
 */
function isSuccessResponse(
    result: unknown
): result is Record<string, unknown> {
    return (
        isRecord(result) &&
        result.success === true
    );
}

/**
 * 본인인증 만료 일시 조회
 *
 * - 응답 데이터 타입 확인
 * - 유효한 날짜 형식 확인
 * - 이미 만료된 인증 정보 제외
 */
function getExpirationTime(
    data: unknown
): number | null {
    if (
        !isRecord(data) ||
        typeof data.expireDt !== "string"
    ) {
        return null;
    }

    const expirationTime = Date.parse(data.expireDt);

    if (
        !Number.isFinite(expirationTime) ||
        expirationTime <= Date.now()
    ) {
        return null;
    }

    return expirationTime;
}

/**
 * 비밀번호 찾기 API 요청
 *
 * - POST 및 JSON 요청 방식 사용
 * - 동일 출처 쿠키 전송
 * - 응답 캐싱 방지
 * - 예상하지 못한 리다이렉트 차단
 * - API 요청 및 응답 본문 처리 제한시간 적용
 */
async function requestPasswordResetApi(
    url: string,
    body: Record<string, string>
) {
    const controller = new AbortController();

    const timeoutId = setTimeout(() => {
        controller.abort();
    }, API_REQUEST_TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            signal: controller.signal,
            body: JSON.stringify(body),
        });

        const result: unknown = await response.json();

        return {
            response,
            result,
        };

    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * ERP 비밀번호 찾기 및 재설정 화면
 *
 * - 로그인 ID 입력
 * - 포트원 휴대전화 본인인증
 * - 본인인증 결과 서버 검증
 * - 새 비밀번호 입력 및 확인
 * - 비밀번호 재설정
 * - 재설정 완료 후 로그인 화면 이동
 *
 * 본인인증 세션 토큰은 HttpOnly 쿠키로 관리하며
 * 클라이언트 상태 및 브라우저 저장소에 저장하지 않습니다.
 */
export default function PasswordResetForm() {

    /**
     * 비밀번호 찾기 진행 상태
     */
    const [step, setStep] =
        useState<PasswordResetStep>("LOGIN_ID");

    /**
     * 사용자 입력 정보
     */
    const [loginId, setLoginId] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");

    /**
     * 요청 처리 및 오류 상태
     */
    const [isLoading, setIsLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState("");

    /**
     * 서버 검증을 완료한 본인인증 요청 ID
     *
     * - 비밀번호 재설정 API의 요청 ID 일치 검증에 사용
     * - 세션 토큰은 기존 HttpOnly 쿠키에만 유지
     * - 새 본인인증 진행, 만료 및 재설정 종료 시 초기화
     */
    const [verifiedIdentityVerificationId, setVerifiedIdentityVerificationId] =
        useState<string | null>(null);

    /**
     * 본인인증 세션 만료 정보
     *
     * - expireTime: 서버에서 반환한 만료 시각
     * - remainingSeconds: 화면에 표시할 남은 시간
     */
    const [expireTime, setExpireTime] =
        useState<number | null>(null);

    const [remainingSeconds, setRemainingSeconds] =
        useState(0);

    /**
     * 중복 요청 방지
     *
     * React 상태가 갱신되기 전에 발생하는
     * 연속 클릭 및 중복 제출을 방지합니다.
     */
    const requestInProgressRef = useRef(false);

    /**
     * 현재 화면의 제목 요소
     *
     * 진행 단계 변경 시 키보드 및 스크린 리더의
     * 접근성을 위해 제목으로 포커스를 이동합니다.
     */
    const headingRef = useRef<HTMLHeadingElement>(null);

    /**
     * 진행 단계 변경 시 제목 포커스 이동
     */
    useEffect(() => {
        headingRef.current?.focus();
    }, [step]);

    /**
     * 본인인증 유효시간 표시
     *
     * - 비밀번호 재설정 단계에서만 동작
     * - 서버에서 반환한 만료 일시 기준으로 계산
     * - 브라우저 타이머 지연에 의한 시간 오차 최소화
     * - 화면 변경 및 컴포넌트 종료 시 타이머 정리
     *
     * 실제 본인인증 만료 여부는 서버에서 검증합니다.
     */
    useEffect(() => {
        if (
            step !== "PASSWORD" ||
            expireTime === null
        ) {
            return;
        }

        function updateRemainingTime() {
            if (expireTime === null) {
                return;
            }

            const seconds = Math.max(
                0,
                Math.ceil(
                    (expireTime - Date.now()) / 1000
                )
            );

            setRemainingSeconds(seconds);
        }

        const intervalId = setInterval(
            updateRemainingTime,
            1000
        );

        return () => {
            clearInterval(intervalId);
        };
    }, [step, expireTime]);

    /**
     * API 요청 시작
     *
     * - 동기적인 중복 요청 검사
     * - 기존 오류 메시지 초기화
     * - 로딩 상태 활성화
     */
    function beginRequest(): boolean {
        if (requestInProgressRef.current) {
            return false;
        }

        requestInProgressRef.current = true;

        setErrorMessage("");
        setIsLoading(true);

        return true;
    }

    /**
     * API 요청 종료
     */
    function finishRequest() {
        requestInProgressRef.current = false;
        setIsLoading(false);
    }

    /**
     * 비밀번호 입력 정보 초기화
     */
    function clearPasswords() {
        setNewPassword("");
        setConfirmPassword("");
    }

    /**
     * 본인인증 요청 ID 및 만료 정보 초기화
     */
    function clearIdentityVerification() {
        setVerifiedIdentityVerificationId(null);
        setExpireTime(null);
        setRemainingSeconds(0);
    }

    /**
     * 본인인증 단계로 이동
     *
     * - 입력된 로그인 ID는 유지
     * - 비밀번호 입력 정보 제거
     * - 기존 인증 만료 정보 제거
     * - 새로운 본인인증 진행 유도
     */
    function restartIdentityVerification(
        message = ""
    ) {
        clearPasswords();
        clearIdentityVerification();

        setErrorMessage(message);
        setStep("IDENTITY");
    }

    /**
     * 로그인 ID 입력 단계로 이동
     */
    function returnToLoginId() {
        if (requestInProgressRef.current) {
            return;
        }

        clearPasswords();
        clearIdentityVerification();

        setErrorMessage("");
        setStep("LOGIN_ID");
    }

    /**
     * 로그인 ID 입력 처리
     *
     * - 공통 로그인 ID 정규화
     * - 공통 로그인 ID 정책 검증
     * - 유효한 형식인 경우 본인인증 단계 이동
     *
     * 실제 계정 존재 여부는 화면에 표시하지 않습니다.
     */
    function handleLoginIdSubmit(
        event: SubmitEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (
            requestInProgressRef.current ||
            step !== "LOGIN_ID"
        ) {
            return;
        }

        setErrorMessage("");

        const normalizedLoginId =
            normalizeLoginId(loginId);

        if (!validateLoginId(normalizedLoginId)) {
            setErrorMessage(
                LOGIN_ID_VALIDATION_MESSAGE
            );

            return;
        }

        setLoginId(normalizedLoginId);
        setStep("IDENTITY");
    }

    /**
     * 휴대전화 본인인증 처리
     *
     * 1. 포트원 환경변수 확인
     * 2. 비밀번호 찾기용 본인인증 세션 생성
     * 3. 포트원 휴대전화 본인인증 실행
     * 4. 본인인증 결과 서버 검증
     * 5. 비밀번호 재설정 단계 이동
     */
    async function handleIdentityVerification() {
        if (
            step !== "IDENTITY" ||
            !beginRequest()
        ) {
            return;
        }

        // 새로운 본인인증 요청 전 이전 인증 정보를 제거합니다.
        clearIdentityVerification();

        try {
            /**
             * 포트원 환경변수 조회
             *
             * 기존 회원가입 본인인증과 동일한
             * Store ID 및 Channel Key 사용
             */
            const storeId =
                process.env.NEXT_PUBLIC_PORTONE_STORE_ID;

            const channelKey =
                process.env.NEXT_PUBLIC_PORTONE_CHANNEL_KEY;

            if (!storeId || !channelKey) {
                setErrorMessage(
                    "본인인증 서비스 설정을 확인해 주세요."
                );

                return;
            }

            /**
             * 비밀번호 찾기용 본인인증 요청
             *
             * - 로그인 ID 전달
             * - 서버에서 본인인증 세션 생성
             * - HttpOnly 세션 쿠키 발급
             */
            const {
                response: requestResponse,
                result: requestResult,
            } = await requestPasswordResetApi(
                `${PASSWORD_RESET_API}/identity/request`,
                {
                    loginId,
                }
            );

            /**
             * 본인인증 요청 응답 검증
             */
            if (
                requestResponse.status !== 201 ||
                !isSuccessResponse(requestResult)
            ) {
                setErrorMessage(
                    getResponseMessage(
                        requestResult,
                        "본인인증 요청에 실패했습니다."
                    )
                );

                return;
            }

            const requestData = requestResult.data;

            /**
             * 본인인증 요청 ID 및 만료 일시 검증
             */
            if (
                !isRecord(requestData) ||
                typeof requestData.identityVerificationId !==
                "string" ||
                !/^[a-f0-9]{32}$/.test(
                    requestData.identityVerificationId
                ) ||
                getExpirationTime(requestData) === null
            ) {
                setErrorMessage(
                    "유효한 본인인증 요청 정보를 확인할 수 없습니다."
                );

                return;
            }

            const identityVerificationId =
                requestData.identityVerificationId;

            /**
             * 포트원 휴대전화 본인인증 실행
             *
             * - 기존 회원가입 본인인증 SDK 재사용
             * - 서버에서 발급한 본인인증 요청 ID 사용
             */
            const identityResponse =
                await PortOne.requestIdentityVerification({
                    storeId,
                    channelKey,
                    identityVerificationId,
                });

            /**
             * 본인인증 취소 및 실패 여부 확인
             *
             * 포트원 SDK의 성공 응답만으로
             * 본인인증을 완료 처리하지 않습니다.
             */
            if (
                !identityResponse ||
                identityResponse.code !== undefined
            ) {
                setErrorMessage(
                    "본인인증이 취소되었거나 완료되지 않았습니다."
                );

                return;
            }

            /**
             * 본인인증 결과 서버 검증
             *
             * - 본인인증 세션 검증
             * - 포트원 인증 결과 조회
             * - 사용자 및 사원 정보 검증
             * - 인증 버전 일치 여부 확인
             */
            const {
                response: verifyResponse,
                result: verifyResult,
            } = await requestPasswordResetApi(
                `${PASSWORD_RESET_API}/identity/verify`,
                {
                    identityVerificationId,
                }
            );

            /**
             * 본인인증 검증 결과 확인
             */
            if (
                verifyResponse.status !== 200 ||
                !isSuccessResponse(verifyResult)
            ) {
                setErrorMessage(
                    getResponseMessage(
                        verifyResult,
                        "본인인증 검증에 실패했습니다."
                    )
                );

                return;
            }

            /**
             * 본인인증 만료 일시 확인
             */
            const expirationTime =
                getExpirationTime(verifyResult.data);

            if (expirationTime === null) {
                setErrorMessage(
                    "본인인증 유효시간이 만료되었습니다. 다시 진행해 주세요."
                );

                return;
            }

            /**
             * 비밀번호 재설정 단계 이동
             *
             * 서버에서 검증한 요청 ID를 보관하여
             * 비밀번호 재설정 시 동일한 인증 요청을 전달합니다.
             */
            clearPasswords();

            setVerifiedIdentityVerificationId(identityVerificationId);
            setExpireTime(expirationTime);

            setRemainingSeconds(
                Math.max(
                    0,
                    Math.ceil(
                        (expirationTime - Date.now()) /
                        1000
                    )
                )
            );

            setStep("PASSWORD");

        } catch {
            /**
             * 본인인증 요청 및 외부 서비스 오류 처리
             *
             * - 네트워크 연결 실패
             * - API 요청 제한시간 초과
             * - 포트원 SDK 실행 오류
             * - 응답 데이터 처리 오류
             */
            setErrorMessage(
                "본인인증 처리 중 오류가 발생했습니다. 다시 진행해 주세요."
            );

        } finally {
            finishRequest();
        }
    }

    /**
     * 비밀번호 재설정 결과 확인 불가 처리
     *
     * - 비밀번호 입력 정보 제거
     * - 본인인증 만료 정보 제거
     * - 동일 요청 자동 재시도 방지
     * - 변경된 비밀번호로 로그인 확인 유도
     *
     * 서버에서 비밀번호 변경을 완료했지만
     * 클라이언트가 응답을 받지 못한 경우를 고려합니다.
     */
    function showUnknownResult() {
        clearPasswords();
        clearIdentityVerification();

        setErrorMessage("");
        setStep("UNKNOWN_RESULT");
    }

    /**
     * 비밀번호 재설정 처리
     *
     * - 본인인증 유효시간 확인
     * - 공통 비밀번호 정책 검증
     * - 비밀번호 확인 일치 여부 검증
     * - 비밀번호 재설정 API 호출
     * - 응답 상태에 따른 화면 처리
     */
    async function handlePasswordReset(
        event: SubmitEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (
            step !== "PASSWORD" ||
            requestInProgressRef.current
        ) {
            return;
        }

        setErrorMessage("");

        /**
         * 본인인증 유효시간 확인
         */
        if (
            expireTime === null ||
            expireTime <= Date.now()
        ) {
            restartIdentityVerification(
                "본인인증 유효시간이 만료되었습니다. 다시 진행해 주세요."
            );

            return;
        }

        /**
         * 본인인증 요청 ID 확인
         *
         * 검증된 요청 ID가 없는 상태에서는 재설정을 요청하지 않습니다.
         */
        if (!verifiedIdentityVerificationId) {
            restartIdentityVerification(
                "본인인증 정보를 확인할 수 없습니다. 다시 진행해 주세요."
            );

            return;
        }

        /**
         * 새 비밀번호 유효성 검증
         */
        if (!validatePassword(newPassword)) {
            setErrorMessage(
                PASSWORD_VALIDATION_MESSAGE
            );

            return;
        }

        /**
         * 새 비밀번호 확인 입력값 비교
         *
         * - 비밀번호 원본 유지
         * - trim 등 문자열 변경 처리하지 않음
         */
        if (newPassword !== confirmPassword) {
            setErrorMessage(
                "새 비밀번호와 비밀번호 확인이 일치하지 않습니다."
            );

            return;
        }

        if (!beginRequest()) {
            return;
        }

        try {
            /**
             * 비밀번호 재설정 API 호출
             *
             * - 검증된 본인인증 요청 ID와 새 비밀번호 전달
             * - 대상 사용자 정보는 서버에서 결정
             * - 본인인증 세션 쿠키 자동 전송
             */
            const {
                response,
                result,
            } = await requestPasswordResetApi(
                PASSWORD_RESET_API,
                {
                    identityVerificationId: verifiedIdentityVerificationId,
                    newPassword,
                }
            );

            /**
             * 비밀번호 재설정 성공 처리
             */
            if (
                response.status === 200 &&
                isSuccessResponse(result)
            ) {
                clearPasswords();
                clearIdentityVerification();

                setStep("COMPLETE");

                return;
            }

            /**
             * 정상적인 오류 응답 여부 확인
             *
             * 예상하지 못한 응답 형식인 경우
             * 실제 비밀번호 변경 여부를 확정하지 않습니다.
             */
            if (
                !isRecord(result) ||
                result.success !== false
            ) {
                showUnknownResult();

                return;
            }

            /**
             * 본인인증 세션 오류 및 동시 변경 충돌
             *
             * - 기존 인증 정보 사용 중단
             * - 새로운 본인인증 진행
             */
            if (
                response.status === 401 ||
                response.status === 409
            ) {
                restartIdentityVerification(
                    getResponseMessage(
                        result,
                        "본인인증을 다시 진행해 주세요."
                    )
                );

                return;
            }

            /**
             * 비밀번호 정책 위반 및 기존 비밀번호 재사용
             *
             * - 본인인증 세션 유지
             * - 새 비밀번호 다시 입력
             */
            if (response.status === 400) {
                clearPasswords();

                setErrorMessage(
                    getResponseMessage(
                        result,
                        "새 비밀번호를 확인해 주세요."
                    )
                );

                return;
            }

            /**
             * 허용되지 않은 요청 및 요청 형식 오류
             *
             * 서버에서 비밀번호 재설정 서비스를
             * 실행하기 전에 차단한 요청입니다.
             */
            if (
                response.status === 403 ||
                response.status === 415
            ) {
                clearPasswords();

                setErrorMessage(
                    getResponseMessage(
                        result,
                        "허용되지 않은 요청입니다."
                    )
                );

                return;
            }

            /**
             * 서버 오류 및 예상하지 못한 응답
             *
             * 비밀번호 재설정 결과 확인 불가 처리
             */
            showUnknownResult();

        } catch {
            /**
             * 네트워크 오류 및 응답 제한시간 초과
             *
             * 클라이언트 요청 중단이 서버 트랜잭션의
             * 롤백을 보장하지 않으므로 자동 재시도하지 않습니다.
             */
            showUnknownResult();

        } finally {
            finishRequest();
        }
    }

    /**
     * 현재 진행 단계 인덱스
     *
     * 결과 확인 불가 화면에서는
     * 비밀번호 재설정 단계까지 표시합니다.
     */
    const currentStepIndex =
        step === "UNKNOWN_RESULT"
            ? 2
            : RESET_STEPS.findIndex(
                (item) => item.key === step
            );

    /**
     * 본인인증 남은 시간 표시
     *
     * 예: 9분 5초 → 09:05
     */
    const remainingMinutesText = String(
        Math.floor(remainingSeconds / 60)
    ).padStart(2, "0");

    const remainingSecondsText = String(
        remainingSeconds % 60
    ).padStart(2, "0");

    /**
     * 본인인증 유효시간 만료 여부
     */
    const isExpired =
        step === "PASSWORD" &&
        remainingSeconds <= 0;

    return (
        <div className="auth-screen auth-screen--reset">
            <div className="auth-card auth-card--medium">


                {/* 비밀번호 찾기 진행 단계 */}
                <ol
                    aria-label="비밀번호 찾기 진행 단계"
                    className="mb-8 grid grid-cols-4 gap-2"
                >
                    {RESET_STEPS.map((item, index) => {
                        const isCurrent =
                            index === currentStepIndex;

                        const isCompleted =
                            index < currentStepIndex;

                        return (
                            <li
                                key={item.key}
                                aria-current={
                                    isCurrent
                                        ? "step"
                                        : undefined
                                }
                                className="flex flex-col items-center gap-2 text-center"
                            >
                                <span
                                    className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold ${
                                        isCurrent
                                            ? "bg-blue-600 text-white"
                                            : isCompleted
                                                ? "bg-blue-100 text-blue-700"
                                                : "bg-slate-100 text-slate-400"
                                    }`}
                                >
                                    {index + 1}
                                </span>

                                <span
                                    className={`text-xs ${
                                        isCurrent
                                            ? "font-semibold text-blue-600"
                                            : isCompleted
                                                ? "text-blue-700"
                                                : "text-slate-400"
                                    }`}
                                >
                                    {item.label}
                                </span>
                            </li>
                        );
                    })}
                </ol>

                {/* STEP 1. 로그인 ID 입력 */}
                {step === "LOGIN_ID" && (
                    <section>
                        <div className="mb-6">
                            <h1
                                ref={headingRef}
                                tabIndex={-1}
                                className="text-xl font-bold text-slate-900 outline-none"
                            >
                                비밀번호 찾기
                            </h1>

                            <p className="mt-2 text-sm leading-relaxed text-slate-500">
                                비밀번호를 재설정할 계정의
                                아이디를 입력해 주세요.
                            </p>
                        </div>

                        <form
                            onSubmit={handleLoginIdSubmit}
                            noValidate
                            className="space-y-5"
                        >
                            <div>
                                <label
                                    htmlFor="resetLoginId"
                                    className="mb-2 block text-sm font-medium text-slate-700"
                                >
                                    아이디
                                </label>

                                <input
                                    id="resetLoginId"
                                    type="text"
                                    autoComplete="username"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    maxLength={20}
                                    value={loginId}
                                    onChange={(event) =>
                                        setLoginId(
                                            event.target.value
                                        )
                                    }
                                    placeholder="아이디를 입력하세요."
                                    required
                                    className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500"
                                />
                            </div>

                            {errorMessage && (
                                <p
                                    role="alert"
                                    className="text-sm text-red-600"
                                >
                                    {errorMessage}
                                </p>
                            )}

                            <button
                                type="submit"
                                className="w-full rounded-lg bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700"
                            >
                                다음
                            </button>
                        </form>

                        <div className="mt-5 text-center">
                            <Link
                                href="/login"
                                className="text-sm text-slate-500 hover:text-slate-700"
                            >
                                로그인 화면으로 돌아가기
                            </Link>
                        </div>
                    </section>
                )}

                {/* STEP 2. 휴대전화 본인인증 */}
                {step === "IDENTITY" && (
                    <section>
                        <div className="mb-6">
                            <h1
                                ref={headingRef}
                                tabIndex={-1}
                                className="text-xl font-bold text-slate-900 outline-none"
                            >
                                휴대전화 본인인증
                            </h1>

                            <p className="mt-2 text-sm leading-relaxed text-slate-500">
                                안전한 비밀번호 재설정을 위해
                                본인인증을 진행해 주세요.
                            </p>
                        </div>

                        {/* 비밀번호 찾기 대상 아이디 */}
                        <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                            <p className="text-xs font-medium text-slate-500">
                                입력한 아이디
                            </p>

                            <p className="mt-1 break-all font-semibold text-slate-900">
                                {loginId}
                            </p>
                        </div>

                        {/* 본인인증 안내 */}
                        <div className="mb-5 rounded-lg bg-blue-50 p-4 text-sm leading-relaxed text-blue-800">
                            회사에 등록된 사원 정보와
                            본인인증 정보가 일치해야
                            비밀번호를 재설정할 수 있습니다.
                        </div>

                        {errorMessage && (
                            <p
                                role="alert"
                                className="mb-4 text-sm text-red-600"
                            >
                                {errorMessage}
                            </p>
                        )}

                        <div className="space-y-3">
                            <button
                                type="button"
                                onClick={
                                    handleIdentityVerification
                                }
                                disabled={isLoading}
                                className="auth-primary-button"
                            >
                                {isLoading
                                    ? "본인인증 진행 중..."
                                    : "휴대전화 본인인증"}
                            </button>

                            <button
                                type="button"
                                onClick={returnToLoginId}
                                disabled={isLoading}
                                className="w-full rounded-lg border border-slate-300 py-3 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                이전
                            </button>
                        </div>

                        {!isLoading && (
                            <div className="mt-5 text-center">
                                <Link
                                    href="/login"
                                    className="text-sm text-slate-500 hover:text-slate-700"
                                >
                                    로그인 화면으로 돌아가기
                                </Link>
                            </div>
                        )}
                    </section>
                )}

                {/* STEP 3. 비밀번호 재설정 */}
                {step === "PASSWORD" && (
                    <section>
                        <div className="mb-6">
                            <h1
                                ref={headingRef}
                                tabIndex={-1}
                                className="text-xl font-bold text-slate-900 outline-none"
                            >
                                비밀번호 재설정
                            </h1>

                            <p className="mt-2 text-sm leading-relaxed text-slate-500">
                                새로 사용할 비밀번호를
                                입력해 주세요.
                            </p>
                        </div>

                        {/* 본인인증 완료 및 유효시간 표시 */}
                        <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                            <div className="flex items-center justify-between gap-3">
                                <span
                                    className={`text-sm font-medium ${
                                        isExpired
                                            ? "text-red-600"
                                            : "text-green-700"
                                    }`}
                                >
                                    {isExpired
                                        ? "본인인증 만료"
                                        : "본인인증 완료"}
                                </span>

                                <span
                                    className={`font-mono text-sm font-semibold ${
                                        remainingSeconds <= 60
                                            ? "text-red-600"
                                            : "text-slate-700"
                                    }`}
                                >
                                    {remainingMinutesText}
                                    :
                                    {remainingSecondsText}
                                </span>
                            </div>

                            <p className="mt-2 text-xs leading-relaxed text-slate-500">
                                본인인증 유효시간 내에
                                비밀번호 재설정을 완료해 주세요.
                            </p>
                        </div>

                        <form
                            onSubmit={handlePasswordReset}
                            noValidate
                            className="space-y-5"
                        >
                            {/* 새 비밀번호 */}
                            <div>
                                <label
                                    htmlFor="resetNewPassword"
                                    className="mb-2 block text-sm font-medium text-slate-700"
                                >
                                    새 비밀번호
                                </label>

                                <input
                                    id="resetNewPassword"
                                    type="password"
                                    autoComplete="new-password"
                                    maxLength={20}
                                    value={newPassword}
                                    onChange={(event) =>
                                        setNewPassword(
                                            event.target.value
                                        )
                                    }
                                    disabled={
                                        isLoading ||
                                        isExpired
                                    }
                                    aria-describedby="resetPasswordPolicy"
                                    placeholder="새 비밀번호를 입력하세요."
                                    required
                                    className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500 disabled:bg-slate-100"
                                />

                                <p
                                    id="resetPasswordPolicy"
                                    className="mt-2 text-xs leading-relaxed text-slate-500"
                                >
                                    {PASSWORD_VALIDATION_MESSAGE}
                                </p>
                            </div>

                            {/* 새 비밀번호 확인 */}
                            <div>
                                <label
                                    htmlFor="resetConfirmPassword"
                                    className="mb-2 block text-sm font-medium text-slate-700"
                                >
                                    새 비밀번호 확인
                                </label>

                                <input
                                    id="resetConfirmPassword"
                                    type="password"
                                    autoComplete="new-password"
                                    maxLength={20}
                                    value={confirmPassword}
                                    onChange={(event) =>
                                        setConfirmPassword(
                                            event.target.value
                                        )
                                    }
                                    disabled={
                                        isLoading ||
                                        isExpired
                                    }
                                    placeholder="새 비밀번호를 다시 입력하세요."
                                    required
                                    className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500 disabled:bg-slate-100"
                                />

                                {confirmPassword &&
                                    newPassword !==
                                    confirmPassword && (
                                        <p className="mt-2 text-xs text-red-600">
                                            비밀번호가 일치하지 않습니다.
                                        </p>
                                    )}
                            </div>

                            {/* 기존 로그인 세션 종료 안내 */}
                            <div className="rounded-lg bg-blue-50 p-4 text-sm leading-relaxed text-blue-800">
                                비밀번호를 재설정하면 보안을 위해
                                기존 로그인 세션이 모두 종료됩니다.
                            </div>

                            {errorMessage && (
                                <p
                                    role="alert"
                                    className="text-sm text-red-600"
                                >
                                    {errorMessage}
                                </p>
                            )}

                            {isExpired && !isLoading && (
                                <p
                                    role="alert"
                                    className="text-sm text-red-600"
                                >
                                    본인인증 유효시간이 만료되었습니다.
                                    본인인증을 다시 진행해 주세요.
                                </p>
                            )}

                            <button
                                type="submit"
                                disabled={
                                    isLoading ||
                                    isExpired
                                }
                                className="auth-primary-button"
                            >
                                {isLoading
                                    ? "비밀번호 재설정 중..."
                                    : "비밀번호 재설정"}
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    restartIdentityVerification()
                                }
                                disabled={isLoading}
                                className="w-full rounded-lg border border-slate-300 py-3 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                본인인증 다시 진행
                            </button>
                        </form>

                        {!isLoading && (
                            <div className="mt-5 text-center">
                                <Link
                                    href="/login"
                                    className="text-sm text-slate-500 hover:text-slate-700"
                                >
                                    로그인 화면으로 돌아가기
                                </Link>
                            </div>
                        )}
                    </section>
                )}

                {/* STEP 4. 비밀번호 재설정 완료 */}
                {step === "COMPLETE" && (
                    <section className="text-center">

                        {/* 완료 아이콘 */}
                        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600">
                            <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="h-8 w-8"
                                aria-hidden="true"
                            >
                                <path d="M5 12l4 4L19 6" />
                            </svg>
                        </div>

                        <h1
                            ref={headingRef}
                            tabIndex={-1}
                            className="text-xl font-bold text-slate-900 outline-none"
                        >
                            비밀번호 재설정 완료
                        </h1>

                        <p className="mt-3 text-sm leading-relaxed text-slate-500">
                            비밀번호가 정상적으로 재설정되었습니다.
                            <br />
                            변경된 비밀번호로 다시 로그인해 주세요.
                        </p>

                        <Link
                            href="/login"
                            replace
                            className="mt-8 block w-full rounded-lg bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700"
                        >
                            로그인
                        </Link>
                    </section>
                )}

                {/* 비밀번호 재설정 결과 확인 불가 */}
                {step === "UNKNOWN_RESULT" && (
                    <section className="text-center">

                        {/* 결과 확인 안내 아이콘 */}
                        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                            <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="h-8 w-8"
                                aria-hidden="true"
                            >
                                <circle
                                    cx="12"
                                    cy="12"
                                    r="9"
                                />
                                <path d="M12 8v4" />
                                <path d="M12 16h.01" />
                            </svg>
                        </div>

                        <h1
                            ref={headingRef}
                            tabIndex={-1}
                            className="text-xl font-bold text-slate-900 outline-none"
                        >
                            비밀번호 재설정 결과 확인
                        </h1>

                        <p className="mt-3 text-sm leading-relaxed text-slate-500">
                            비밀번호 재설정 결과를
                            확인하지 못했습니다.
                            <br />
                            서버에서 비밀번호 변경이
                            완료되었을 수 있습니다.
                        </p>

                        <div className="mt-5 rounded-lg bg-amber-50 p-4 text-left text-sm leading-relaxed text-amber-800">
                            먼저 새로 입력했던 비밀번호로
                            로그인을 시도해 주세요.
                            <br />
                            로그인이 되지 않는 경우
                            비밀번호 찾기를 다시 진행해 주세요.
                        </div>

                        <Link
                            href="/login"
                            replace
                            className="mt-8 block w-full rounded-lg bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700"
                        >
                            로그인 화면으로 이동
                        </Link>
                    </section>
                )}
            </div>
        </div>
    );
}
