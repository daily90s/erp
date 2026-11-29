"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import * as PortOne from "@portone/browser-sdk/v2";

/**
 * 회원가입 본인인증 화면
 *
 * - 본인인증 요청 API 호출
 * - 포트원 NHN KCP 본인인증 실행
 * - 본인인증 결과 서버 검증
 * - 검증 성공 시 회원가입 정보 입력 화면으로 이동
 */
export default function IdentityVerificationForm() {
    const router = useRouter();

    const [isLoading, setIsLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState("");

    /**
     * 휴대전화 본인인증 처리
     */
    async function handleIdentityVerification() {
        if (isLoading) return;

        setErrorMessage("");
        setIsLoading(true);

        try {
            /**
             * 포트원 환경변수 조회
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
             * 본인인증 요청 및 세션 생성
             */
            const requestResponse = await fetch(
                "/api/auth/identity/request",
                {
                    method: "POST",
                    credentials: "same-origin",
                }
            );

            const requestResult =
                await requestResponse.json();

            if (
                !requestResponse.ok ||
                !requestResult.success
            ) {
                setErrorMessage(
                    requestResult.message ||
                    "본인인증 요청에 실패했습니다."
                );
                return;
            }

            const identityVerificationId =
                requestResult.data.identityVerificationId;

            /**
             * 포트원 휴대전화 본인인증 실행
             */
            const identityResponse =
                await PortOne.requestIdentityVerification({
                    storeId,
                    channelKey,
                    identityVerificationId,
                });

            /**
             * 본인인증 취소 및 실패 여부 확인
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
             * - 인증 세션 검증
             * - 포트원 인증 결과 조회
             * - 사원 정보 일치 여부 확인
             * - 재직 및 회원가입 여부 확인
             */
            const verifyResponse = await fetch(
                "/api/auth/identity/verify",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    credentials: "same-origin",
                    body: JSON.stringify({
                        identityVerificationId,
                    }),
                }
            );

            const verifyResult =
                await verifyResponse.json();

            if (
                !verifyResponse.ok ||
                !verifyResult.success
            ) {
                setErrorMessage(
                    verifyResult.message ||
                    "본인인증 검증에 실패했습니다."
                );
                return;
            }

            /**
             * 회원가입 정보 입력 화면 이동
             */
            router.replace("/register/form");
        } catch {
            setErrorMessage(
                "본인인증 처리 중 오류가 발생했습니다."
            );
        } finally {
            setIsLoading(false);
        }
    }

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
            <div className="w-full max-w-md rounded-xl bg-white p-10 shadow-lg">

                {/* 시스템 제목 */}
                <div className="mb-8 text-center">
                    <h1 className="text-3xl font-bold text-slate-900">
                        ERP SYSTEM
                    </h1>

                    <p className="mt-2 text-sm text-slate-500">
                        사내 통합관리 시스템
                    </p>
                </div>

                {/* 회원가입 진행 단계 */}
                <div className="mb-8 flex items-start justify-between">

                    <div className="flex flex-1 flex-col items-center">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
                            1
                        </div>

                        <span className="mt-2 text-xs font-semibold text-blue-600">
                            본인인증
                        </span>
                    </div>

                    <div className="mt-4 h-px w-8 bg-slate-300" />

                    <div className="flex flex-1 flex-col items-center">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-500">
                            2
                        </div>

                        <span className="mt-2 text-xs text-slate-500">
                            정보 입력
                        </span>
                    </div>

                    <div className="mt-4 h-px w-8 bg-slate-300" />

                    <div className="flex flex-1 flex-col items-center">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-500">
                            3
                        </div>

                        <span className="mt-2 text-xs text-slate-500">
                            가입 완료
                        </span>
                    </div>

                </div>

                {/* 본인인증 안내 */}
                <div className="mb-8 border-t border-slate-200 pt-8 text-center">

                    <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            fill="none"
                            viewBox="0 0 24 24"
                            strokeWidth={1.5}
                            stroke="currentColor"
                            className="h-8 w-8"
                            aria-hidden="true"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M9 12.75 11.25 15 15 9.75M21 12c0 5-4 8.5-9 10-5-1.5-9-5-9-10V5l9-3 9 3v7Z"
                            />
                        </svg>
                    </div>

                    <h2 className="text-xl font-bold text-slate-900">
                        휴대전화 본인인증
                    </h2>

                    <p className="mt-3 text-sm leading-relaxed text-slate-500">
                        회원가입을 위해 본인인증을 진행해 주세요.
                        <br />
                        등록된 재직 사원만 가입할 수 있습니다.
                    </p>

                </div>

                {/* 오류 메시지 */}
                {errorMessage && (
                    <p
                        role="alert"
                        className="mb-4 text-center text-sm text-red-600"
                    >
                        {errorMessage}
                    </p>
                )}

                {/* 본인인증 버튼 */}
                <button
                    type="button"
                    onClick={handleIdentityVerification}
                    disabled={isLoading}
                    className="w-full rounded-lg bg-blue-600 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                >
                    {isLoading
                        ? "본인인증 진행 중..."
                        : "휴대전화 본인인증"}
                </button>

                {/* 로그인 화면 이동 */}
                <div className="mt-6 text-center">
                    <Link
                        href="/login"
                        className="text-sm text-slate-500 transition hover:text-blue-600"
                    >
                        로그인 화면으로 돌아가기
                    </Link>
                </div>

            </div>
        </div>
    );
}