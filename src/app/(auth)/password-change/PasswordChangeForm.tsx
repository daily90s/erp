"use client";

import {
    useRef,
    useState,
} from "react";
import ChangePasswordModal, {
    type PasswordChangeResult,
} from "@/components/auth/ChangePasswordModal";

/**
 * 강제 비밀번호 변경 화면 상태
 *
 * - EDITING: 비밀번호 입력 및 변경 가능
 * - SUBMITTING: 비밀번호 변경 요청 진행 중
 * - COMPLETED: 비밀번호 변경 완료
 * - AUTHENTICATION_EXPIRED: 인증 정보 무효화
 * - UNKNOWN_RESULT: 비밀번호 변경 결과 확인 불가
 */
type PasswordChangeStatus =
    | "EDITING"
    | "SUBMITTING"
    | "COMPLETED"
    | "AUTHENTICATION_EXPIRED"
    | "UNKNOWN_RESULT";

/**
 * 강제 비밀번호 변경 화면
 *
 * - 기존 공통 비밀번호 변경 모달 재사용
 * - 강제 비밀번호 변경 전용 인증 유형 전달
 * - 동기적 중복 요청 방지
 * - 비밀번호 변경 완료 안내
 * - 인증 만료 및 변경 결과 확인 불가 처리
 * - 로그아웃 및 로그인 화면 이동
 *
 * 정식 로그인 상태가 아니므로 AuthProvider 및
 * SSE 연결에 의존하지 않고 독립적으로 동작합니다.
 */
export default function PasswordChangeForm() {

    /**
     * 비밀번호 변경 화면 상태
     */
    const [status, setStatus] =
        useState<PasswordChangeStatus>("EDITING");

    /**
     * 비밀번호 변경 결과 안내 메시지
     */
    const [message, setMessage] =
        useState<string>("");

    /**
     * 로그아웃 요청 진행 상태
     */
    const [loggingOut, setLoggingOut] =
        useState<boolean>(false);

    /**
     * 로그아웃 오류 메시지
     */
    const [logoutError, setLogoutError] =
        useState<string>("");

    /**
     * 비밀번호 변경 및 로그아웃 요청 상태 참조
     *
     * React 상태 변경 및 렌더링 완료 여부와 관계없이
     * 중복 요청을 동기적으로 차단합니다.
     */
    const submittingRef = useRef(false);

    const loggingOutRef = useRef(false);

    /**
     * 비밀번호 변경 모달 표시 여부
     *
     * 비밀번호 변경이 완료되거나 인증 상태를
     * 확인할 수 없는 경우 결과 안내 화면을 표시합니다.
     */
    const isModalOpen =
        status === "EDITING" ||
        status === "SUBMITTING";

    /**
     * 비밀번호 변경 요청 시작 처리
     *
     * 비밀번호 변경 또는 로그아웃 요청이
     * 진행 중인 경우 새로운 요청을 차단합니다.
     *
     * @returns 비밀번호 변경 요청 허용 여부
     */
    function handleSubmitStart(): boolean {

        if (
            status !== "EDITING" ||
            submittingRef.current ||
            loggingOutRef.current
        ) {
            return false;
        }

        submittingRef.current = true;

        setStatus("SUBMITTING");

        return true;
    }

    /**
     * 비밀번호 변경 요청 결과 처리
     *
     * 공통 비밀번호 변경 모달에서 전달받은
     * 요청 결과에 따라 화면 상태를 변경합니다.
     *
     * 비밀번호 변경 성공 시 자동 로그인하지 않으며,
     * 변경된 비밀번호로 다시 로그인하도록 안내합니다.
     *
     * @param result 비밀번호 변경 요청 처리 결과
     */
    async function handleSubmitResult(
        result: PasswordChangeResult
    ): Promise<void> {

        try {

            switch (result.type) {

                /**
                 * 비밀번호 변경 성공
                 */
                case "SUCCESS":

                    setMessage(
                        "비밀번호가 변경되었습니다. 변경된 비밀번호로 다시 로그인해 주세요."
                    );

                    setStatus("COMPLETED");

                    break;

                /**
                 * 사용자 인증 실패
                 */
                case "UNAUTHORIZED":

                    setMessage(
                        "인증 정보가 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요."
                    );

                    setStatus("AUTHENTICATION_EXPIRED");

                    break;

                /**
                 * 비밀번호 입력값 검증 실패
                 *
                 * 공통 모달에서 오류 메시지를 표시하므로
                 * 입력 가능한 상태로 복구합니다.
                 */
                case "VALIDATION_ERROR":

                    setStatus("EDITING");

                    break;

                /**
                 * 허용되지 않는 요청
                 *
                 * 동일한 요청을 반복하지 않도록
                 * 로그인 화면으로 이동할 수 있게 안내합니다.
                 */
                case "REQUEST_ERROR":

                    setMessage(result.message);

                    setStatus("UNKNOWN_RESULT");

                    break;

                /**
                 * 비밀번호 변경 요청 충돌
                 *
                 * 다른 요청에서 비밀번호 또는 인증 상태가
                 * 변경되었을 가능성이 있으므로 재로그인합니다.
                 */
                case "CONFLICT":

                    setMessage(
                        "계정 인증 상태가 변경되었습니다. 다시 로그인해 주세요."
                    );

                    setStatus("AUTHENTICATION_EXPIRED");

                    break;

                /**
                 * 비밀번호 변경 결과 확인 불가
                 *
                 * 서버에서 이미 변경이 완료되었을 수 있으므로
                 * 비밀번호 변경 요청을 자동으로 재시도하지 않습니다.
                 */
                case "UNKNOWN_RESULT":

                    setMessage(
                        "비밀번호 변경 결과를 확인할 수 없습니다. 로그인 화면에서 변경하려던 새로운 비밀번호로 먼저 로그인해 주세요."
                    );

                    setStatus("UNKNOWN_RESULT");

                    break;
            }

        } finally {

            submittingRef.current = false;
        }
    }

    /**
     * 로그아웃 및 로그인 화면 이동
     *
     * - 비밀번호 변경 요청 진행 중 로그아웃 차단
     * - 중복 로그아웃 요청 방지
     * - 서버 인증 쿠키 제거
     * - 로그인 화면으로 전체 페이지 이동
     *
     * 로그아웃 실패 시 인증 쿠키 제거 여부를
     * 확인할 수 없으므로 화면 이동을 수행하지 않습니다.
     */
    async function handleLogout(): Promise<void> {

        if (
            submittingRef.current ||
            loggingOutRef.current
        ) {
            return;
        }

        loggingOutRef.current = true;

        setLoggingOut(true);

        setLogoutError("");

        try {

            /**
             * 공통 로그아웃 API 호출
             *
             * 강제 비밀번호 변경 전용 인증 쿠키를 포함한
             * 기존 로그인 관련 인증 쿠키를 제거합니다.
             */
            const response = await fetch(
                "/api/auth/logout",
                {
                    method: "POST",
                    credentials: "same-origin",
                    cache: "no-store",
                    redirect: "error",
                    signal: AbortSignal.timeout(10_000),
                }
            );

            const result: unknown =
                await response.json().catch(() => null);

            /**
             * 로그아웃 API 응답 검증
             */
            if (
                !response.ok ||
                typeof result !== "object" ||
                result === null ||
                !("success" in result) ||
                result.success !== true
            ) {
                throw new Error("LOGOUT_FAILED");
            }

            /**
             * 로그인 화면으로 이동
             *
             * 기존 클라이언트 상태를 유지하지 않도록
             * 전체 페이지 이동을 수행합니다.
             */
            window.location.replace("/login");

        } catch {

            setLogoutError(
                "로그아웃 처리 중 오류가 발생했습니다. 다시 시도해 주세요."
            );

        } finally {

            loggingOutRef.current = false;

            setLoggingOut(false);
        }
    }

    return (
        <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8">

            {/* 비밀번호 변경 결과 안내 화면 */}
            {!isModalOpen && (

                <section className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-8 shadow-sm">

                    <h1 className="text-xl font-semibold text-slate-900">

                        {status === "COMPLETED"
                            ? "비밀번호 변경 완료"
                            : "로그인 상태 확인"}

                    </h1>

                    <p
                        role="status"
                        className="mt-4 whitespace-pre-line text-sm leading-relaxed text-slate-600"
                    >
                        {message}
                    </p>

                    {/* 로그아웃 오류 메시지 */}
                    {logoutError && (

                        <div
                            role="alert"
                            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
                        >
                            {logoutError}
                        </div>

                    )}

                    {/* 로그인 화면 이동 버튼 */}
                    <button
                        type="button"
                        disabled={loggingOut}
                        onClick={() => void handleLogout()}
                        className="btn-primary mt-6 w-full disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {loggingOut
                            ? "처리 중..."
                            : "로그인 화면으로 이동"}
                    </button>

                </section>

            )}

            {/* 강제 비밀번호 변경 모달 */}
            <ChangePasswordModal
                isOpen={isModalOpen}
                submitting={
                    status === "SUBMITTING" ||
                    loggingOut
                }
                authenticationInvalidated={false}
                authenticationType="PASSWORD_CHANGE_REQUIRED"
                onClose={() => void handleLogout()}
                onSubmitStart={handleSubmitStart}
                onSubmitResult={handleSubmitResult}
            />

            {/* 모달 표시 중 로그아웃 오류 안내 */}
            {isModalOpen && logoutError && (

                <div
                    role="alert"
                    className="fixed bottom-6 left-1/2 z-[9999] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 shadow-lg"
                >
                    {logoutError}
                </div>

            )}

        </main>
    );
}