"use client";

import Button from "@/components/common/Button";

import {
    useEffect,
    useId,
    useRef,
    useState,
    type KeyboardEvent,
} from "react";

/**
 * 비밀번호 변경 완료 모달 Props
 *
 * @property message 비밀번호 변경 완료 메시지
 * @property onConfirm 완료 확인 처리 함수
 *
 * 인증 정보 초기화 및 로그인 화면 이동은
 * 상위 AuthProvider에서 담당합니다.
 */
interface PasswordChangeCompleteModalProps {
    message: string;
    onConfirm: () => void;
}

/**
 * 비밀번호 변경 완료 모달
 *
 * 비밀번호 변경 API 요청이 정상적으로 완료된 경우
 * 사용자에게 변경 결과를 안내하기 위한 모달입니다.
 *
 * - 비밀번호 변경 성공 아이콘 표시
 * - 비밀번호 변경 완료 메시지 표시
 * - 확인 버튼을 통한 로그인 화면 이동 요청
 * - 확인 버튼 초기 포커스 설정
 * - Tab 및 Shift+Tab 포커스 이동 제한
 * - ESC 키를 통한 모달 종료 방지
 * - 배경 클릭을 통한 모달 종료 방지
 * - 확인 버튼 중복 실행 방지
 *
 * 비밀번호 변경 완료 시 기존 로그인 세션은
 * 이미 무효화된 상태이므로 일반적인 모달처럼
 * 취소하거나 기존 업무 화면으로 돌아갈 수 없습니다.
 *
 * 인증 상태 관리 및 로그인 화면 이동은
 * 상위 AuthProvider에서 처리합니다.
 */
export default function PasswordChangeCompleteModal({
                                                        message,
                                                        onConfirm,
                                                    }: PasswordChangeCompleteModalProps) {

    /**
     * 모달 고유 ID
     *
     * 모달 제목 및 설명을 접근성 속성을 통해
     * 연결하기 위해 사용합니다.
     */
    const modalId = useId();

    const titleId = `${modalId}-title`;

    const descriptionId = `${modalId}-description`;

    /**
     * 모달 요소 참조
     *
     * 확인 버튼이 비활성화된 경우
     * 모달 자체에 포커스를 설정하기 위해 사용합니다.
     */
    const modalRef = useRef<HTMLDivElement>(null);

    /**
     * 확인 버튼 요소 참조
     *
     * 모달이 표시되면 확인 버튼에
     * 초기 포커스를 설정하기 위해 사용합니다.
     */
    const confirmButtonRef =
        useRef<HTMLButtonElement>(null);

    /**
     * 완료 확인 처리 진행 상태 참조
     *
     * React 상태 변경에 따른 렌더링이 완료되기 전에
     * 확인 버튼이 반복적으로 실행되는 것을 방지합니다.
     *
     * useRef를 사용하여 동기적으로 상태를 확인합니다.
     */
    const confirmingRef = useRef<boolean>(false);

    /**
     * 완료 확인 처리 진행 상태
     *
     * 확인 버튼 비활성화 및 화면 표시 상태를
     * 관리하기 위해 사용합니다.
     */
    const [confirming, setConfirming] =
        useState<boolean>(false);

    /**
     * 완료 확인 처리 오류 메시지
     *
     * 상위 컴포넌트의 확인 처리 함수에서
     * 동기적 예외가 발생한 경우 사용합니다.
     */
    const [confirmError, setConfirmError] =
        useState<string>("");

    /**
     * 모달 포커스 설정
     *
     * 모달이 처음 표시되면 확인 버튼에
     * 포커스를 설정합니다.
     *
     * 확인 처리 중에는 버튼이 비활성화되므로
     * 모달 자체에 포커스를 설정합니다.
     *
     * 컴포넌트 종료 시 예약된 프레임을 정리합니다.
     *
     * 기존 업무 화면은 인증 무효화로 인해
     * 제거되므로 이전 포커스는 복구하지 않습니다.
     */
    useEffect(() => {

        const focusFrame = requestAnimationFrame(() => {

            if (confirming) {

                modalRef.current?.focus();

                return;
            }

            confirmButtonRef.current?.focus();
        });

        return () => {

            cancelAnimationFrame(focusFrame);
        };

    }, [confirming]);

    /**
     * 비밀번호 변경 완료 확인 처리
     *
     * - 동기적 중복 실행 여부 확인
     * - 기존 오류 메시지 초기화
     * - 확인 버튼 비활성화
     * - 상위 컴포넌트에 완료 확인 전달
     *
     * 실제 로그인 화면 이동은
     * 상위 AuthProvider에서 수행합니다.
     *
     * 확인 처리 중 동기적 예외가 발생한 경우
     * 오류 메시지를 표시하고 확인 버튼을 다시 활성화합니다.
     *
     * 확인 버튼의 재실행은 로그인 화면 이동 요청이며
     * 비밀번호 변경 API를 다시 호출하지 않습니다.
     */
    function handleConfirm(): void {

        /**
         * 중복 확인 처리 방지
         */
        if (confirmingRef.current) {
            return;
        }

        /**
         * 동기적 확인 처리 상태 설정
         */
        confirmingRef.current = true;

        /**
         * 확인 버튼 비활성화 및 오류 메시지 초기화
         */
        setConfirming(true);

        setConfirmError("");

        try {

            /**
             * 상위 컴포넌트에 완료 확인 전달
             */
            onConfirm();

        } catch {

            /**
             * 완료 확인 처리 오류
             *
             * 기존 인증 정보는 복구하지 않으며
             * 로그인 화면 이동만 다시 요청할 수 있도록
             * 확인 처리 상태를 초기화합니다.
             */
            confirmingRef.current = false;

            setConfirming(false);

            setConfirmError(
                "로그인 화면 이동 중 오류가 발생했습니다. 다시 확인해 주세요."
            );
        }
    }

    /**
     * 완료 모달 키보드 이벤트 처리
     *
     * - ESC 키를 통한 모달 종료 방지
     * - Tab 및 Shift+Tab 포커스 이동 제한
     *
     * 완료 모달에는 확인 버튼만 존재하므로
     * 별도의 포커스 가능 요소 목록을 조회하지 않습니다.
     *
     * @param event 모달 키보드 이벤트
     */
    function handleModalKeyDown(
        event: KeyboardEvent<HTMLDivElement>
    ): void {

        /**
         * ESC 키를 통한 모달 종료 방지
         */
        if (event.key === "Escape") {

            event.preventDefault();

            event.stopPropagation();

            return;
        }

        /**
         * Tab 키 이외의 이벤트는
         * 별도로 처리하지 않습니다.
         */
        if (event.key !== "Tab") {
            return;
        }

        /**
         * 모달 외부로 포커스 이동 방지
         *
         * Tab 및 Shift+Tab 모두 동일하게 처리합니다.
         */
        event.preventDefault();

        /**
         * 확인 처리 중에는 모달 자체에
         * 포커스를 유지합니다.
         */
        if (confirmingRef.current) {

            modalRef.current?.focus();

            return;
        }

        /**
         * 확인 버튼에 포커스 유지
         */
        confirmButtonRef.current?.focus();
    }

    return (
        <div className="modal-overlay">

            <div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descriptionId}
                aria-busy={confirming}
                tabIndex={-1}
                onKeyDown={handleModalKeyDown}
                className="modal-container max-w-md"
            >

                {/* 비밀번호 변경 완료 안내 영역 */}
                <div className="flex flex-col items-center text-center">

                    {/* 비밀번호 변경 성공 아이콘 */}
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-100">

                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.8}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-9 w-9 text-green-600"
                            aria-hidden="true"
                        >
                            <circle
                                cx="12"
                                cy="12"
                                r="9"
                            />

                            <path d="m8 12 3 3 5-6" />
                        </svg>

                    </div>

                    {/* 모달 제목 */}
                    <h2
                        id={titleId}
                        className="mt-5 text-xl font-semibold text-slate-900"
                    >
                        비밀번호 변경 완료
                    </h2>

                    {/* 비밀번호 변경 완료 메시지 */}
                    <div
                        id={descriptionId}
                        className="mt-4 w-full rounded-lg bg-slate-50 p-4"
                    >

                        <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600">
                            {message}
                        </p>

                    </div>

                </div>

                {/* 완료 확인 처리 오류 메시지 */}
                {confirmError && (
                    <div
                        role="alert"
                        className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-600"
                    >
                        {confirmError}
                    </div>
                )}

                {/* 하단 확인 버튼 영역 */}
                <div className="mt-6 border-t border-slate-200 pt-4">

                    <Button
                        ref={confirmButtonRef}
                        type="button"
                        disabled={confirming}
                        onClick={handleConfirm}
                        variant="primary" className="w-full disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {confirming
                            ? "이동 중..."
                            : "확인"}
                    </Button>

                </div>

            </div>

        </div>
    );
}
