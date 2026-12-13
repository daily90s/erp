"use client";

import { useState, type SubmitEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/**
 * ERP 로그인 화면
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

            if (!response.ok) {
                setErrorMessage(
                    response.status === 401
                        ? "아이디 또는 비밀번호가 올바르지 않습니다."
                        : "로그인 처리 중 오류가 발생했습니다."
                );
                return;
            }

            // 로그인 API 응답 데이터 조회
            const result = await response.json();

            if (!result.success) {
                setErrorMessage("로그인 처리 중 오류가 발생했습니다.");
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