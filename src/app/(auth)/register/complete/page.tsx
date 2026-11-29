import Link from "next/link";

/**
 * 회원가입 완료 페이지
 *
 * - 회원가입 완료 안내
 * - 회원가입 진행 단계 완료 표시
 * - 정식 로그인 화면 이동
 * - 자동 로그인은 수행하지 않음
 */
export default function RegisterCompletePage() {
    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8">
            <div className="w-full max-w-md rounded-xl bg-white p-10 shadow-lg">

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
                <div className="mb-10 flex items-center justify-between">

                    {/* 본인인증 완료 */}
                    <div className="flex flex-col items-center">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
                            ✓
                        </div>

                        <span className="mt-2 text-xs text-slate-500">
                            본인인증
                        </span>
                    </div>

                    <div className="mx-3 mb-6 h-px flex-1 bg-blue-600" />

                    {/* 정보 입력 완료 */}
                    <div className="flex flex-col items-center">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
                            ✓
                        </div>

                        <span className="mt-2 text-xs text-slate-500">
                            정보 입력
                        </span>
                    </div>

                    <div className="mx-3 mb-6 h-px flex-1 bg-blue-600" />

                    {/* 회원가입 완료 */}
                    <div className="flex flex-col items-center">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
                            ✓
                        </div>

                        <span className="mt-2 text-xs font-medium text-blue-600">
                            가입 완료
                        </span>
                    </div>
                </div>

                {/* 회원가입 완료 안내 */}
                <div className="mb-8 text-center">

                    {/* 완료 아이콘 */}
                    <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-green-100">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-10 w-10 text-green-600"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                            aria-hidden="true"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="m5 12 4 4L19 6"
                            />
                        </svg>
                    </div>

                    <h2 className="text-2xl font-semibold text-slate-900">
                        회원가입 완료
                    </h2>

                    <p className="mt-4 text-sm leading-6 text-slate-600">
                        회원가입이 정상적으로 완료되었습니다.
                    </p>

                    <p className="mt-2 text-sm leading-6 text-slate-500">
                        등록하신 아이디와 비밀번호로
                        <br />
                        ERP 시스템에 로그인해 주세요.
                    </p>
                </div>

                {/* 로그인 화면 이동 */}
                <Link
                    href="/login"
                    replace
                    className="block w-full rounded-lg bg-blue-600 py-3 text-center font-semibold text-white transition hover:bg-blue-700"
                >
                    로그인 화면으로 이동
                </Link>
            </div>
        </div>
    );
}