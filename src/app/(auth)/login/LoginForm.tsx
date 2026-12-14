"use client";

import { useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/**
 * ERP 로그인 화면
 *
 * - 기존 가입 사용자 로그인
 * - 미가입 사원 최초 로그인
 * - 강제 비밀번호 변경 대상 사용자 로그인
 * - 로그인 실패 및 계정 잠금 안내
 * - 비밀번호 찾기 화면 이동
 */
export default function LoginForm() {
    const router = useRouter();

    const [loginId, setLoginId] = useState("");
    const [password, setPassword] = useState("");
    const [errorMessage, setErrorMessage] = useState("");
    const [isLoading, setIsLoading] = useState(false);

    /**
     * 로그인 처리
     *
     * - 기존 가입 사용자: ERP 메인 화면 이동
     * - 미가입 사원: 최초 로그인 후 본인인증 화면 이동
     * - 강제 비밀번호 변경 대상 사용자: 비밀번호 변경 화면 이동
     * - 인증 실패: 공통 로그인 실패 메시지 표시
     * - 계정 잠금: 잠금 유형에 따른 안내 메시지 표시
     *
     * 로그인 실패 횟수 및 계정 잠금 상태는
     * 서버에서 관리하며 화면에서는 직접 변경하지 않습니다.
     */
    async function handleLogin(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();

        if (isLoading) return;

        setErrorMessage("");
        setIsLoading(true);

        try {
            const response = await fetch("/api/auth/login", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                credentials: "same-origin",
                body: JSON.stringify({
                    loginId,
                    password,
                }),
            });

            /**
             * 로그인 API 응답 데이터 조회
             *
             * HTTP 오류 응답에서도 계정 잠금 유형을
             * 확인해야 하므로 응답 성공 여부를 확인하기 전에
             * JSON 데이터를 조회합니다.
             *
             * JSON 형식이 아닌 응답은 null로 처리합니다.
             */
            const result = await response.json().catch(() => null);

            /**
             * 로그인 API 오류 응답 처리
             */
            if (!response.ok) {

                /**
                 * 계정 잠금 상태 처리
                 *
                 * HTTP 423 응답과 서버에서 반환한
                 * 오류 코드를 함께 확인하여
                 * 영구 잠금 및 일시적 잠금을 구분합니다.
                 *
                 * 남은 로그인 시도 횟수 및
                 * 구체적인 잠금 만료 일시는 표시하지 않습니다.
                 */
                if (response.status === 423) {

                    // 영구 잠금 계정
                    if (result?.code === "ACCOUNT_LOCKED") {
                        setErrorMessage(
                            "계정이 잠겼습니다. 비밀번호 찾기 또는 관리자에게 문의해 주세요."
                        );
                        return;
                    }

                    // 일시적 잠금 계정
                    if (
                        result?.code ===
                        "ACCOUNT_TEMPORARILY_LOCKED"
                    ) {
                        setErrorMessage(
                            "로그인 실패 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요."
                        );
                        return;
                    }
                }

                /**
                 * 일반 로그인 인증 실패
                 *
                 * - 존재하지 않는 사용자
                 * - 비밀번호 불일치
                 * - 비활성 계정
                 *
                 * 구체적인 인증 실패 원인을 구분하지 않고
                 * 동일한 안내 메시지를 표시합니다.
                 */
                if (response.status === 401) {
                    setErrorMessage(
                        "아이디 또는 비밀번호가 올바르지 않습니다."
                    );
                    return;
                }

                /**
                 * 기타 로그인 API 오류
                 *
                 * 정의되지 않은 잠금 오류 코드 및
                 * 서버 내부 오류는 공통 메시지로 처리합니다.
                 */
                setErrorMessage(
                    "로그인 처리 중 오류가 발생했습니다."
                );
                return;
            }

            /**
             * 로그인 성공 응답 데이터 검증
             *
             * HTTP 요청이 성공하더라도 응답 데이터가 없거나
             * success 값이 true가 아닌 경우 로그인 처리를
             * 진행하지 않습니다.
             */
            if (result?.success !== true) {
                setErrorMessage(
                    "로그인 처리 중 오류가 발생했습니다."
                );
                return;
            }

            // 미가입 사원 최초 로그인 처리
            if (result.loginType === "INITIAL_LOGIN") {
                router.replace("/register");
                router.refresh();
                return;
            }

            // 강제 비밀번호 변경 대상 사용자 로그인 처리
            if (result.loginType === "PASSWORD_CHANGE_REQUIRED") {
                router.replace("/password-change");
                router.refresh();
                return;
            }

            // 기존 가입 사용자 로그인 처리
            if (result.loginType === "NORMAL") {
                router.replace("/");
                router.refresh();
                return;
            }

            // 유효하지 않은 로그인 유형
            setErrorMessage("로그인 유형을 확인할 수 없습니다.");

        } catch {
            setErrorMessage("서버에 연결할 수 없습니다.");
        } finally {
            setIsLoading(false);
        }
    }

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
            <div className="w-full max-w-md rounded-xl bg-white p-10 shadow-lg">
                <div className="mb-8 text-center">
                    <h1 className="text-3xl font-bold text-slate-900">
                        ERP SYSTEM
                    </h1>
                    <p className="mt-2 text-sm text-slate-500">
                        사내 통합관리 시스템
                    </p>
                </div>

                <form onSubmit={handleLogin} className="space-y-5">
                    <div>
                        <label
                            htmlFor="loginId"
                            className="mb-2 block text-sm font-medium text-slate-700"
                        >
                            아이디
                        </label>
                        <input
                            id="loginId"
                            type="text"
                            autoComplete="username"
                            value={loginId}
                            onChange={(event) => setLoginId(event.target.value)}
                            placeholder="아이디를 입력하세요"
                            required
                            className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500"
                        />
                    </div>

                    <div>
                        <label
                            htmlFor="password"
                            className="mb-2 block text-sm font-medium text-slate-700"
                        >
                            비밀번호
                        </label>
                        <input
                            id="password"
                            type="password"
                            autoComplete="current-password"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            placeholder="비밀번호를 입력하세요"
                            required
                            className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500"
                        />
                    </div>

                    {errorMessage && (
                        <p role="alert" className="text-sm text-red-600">
                            {errorMessage}
                        </p>
                    )}

                    {/* 로그인 버튼 */}
                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full rounded-lg bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                    >
                        {isLoading ? "로그인 중..." : "로그인"}
                    </button>
                </form>

                {/* 비밀번호 찾기 */}
                <div className="mt-5 flex justify-end">
                    {!isLoading && (
                        <Link
                            href="/password-reset"
                            className="text-sm text-slate-500 transition hover:text-blue-600"
                        >
                            비밀번호 찾기
                        </Link>
                    )}
                </div>
            </div>
        </div>
    );
}