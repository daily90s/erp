"use client";

import { useEffect, useRef, useState } from "react";
import {
    CONSENT_TYPE,
    CONSENT_NAME,
    CONSENT_VERSION,
    CONSENT_REQUIRED,
    type ConsentType,
} from "@/features/terms/constants";
import { TERMS_CONTENT } from "@/features/terms/content";

/**
 * 약관 동의 상태 타입
 */
export type ConsentState = Record<ConsentType, boolean>;

/**
 * 약관 전문 모달 유형
 *
 * - NOTIFICATION은 화면 표시용 유형
 * - 실제 DB에 저장되는 약관 유형은 아님
 */
type TermsModalType =
    | ConsentType
    | "NOTIFICATION";

/**
 * 약관 동의 컴포넌트 Props
 */
interface TermsAgreementProps {
    consents: ConsentState;
    onChange: (consents: ConsentState) => void;
    disabled?: boolean;
}

/**
 * 필수 약관 표시 정보
 */
const TERMS_ITEMS = [
    {
        type: CONSENT_TYPE.TERMS,
        required: CONSENT_REQUIRED[CONSENT_TYPE.TERMS],
    },
    {
        type: CONSENT_TYPE.PRIVACY,
        required: CONSENT_REQUIRED[CONSENT_TYPE.PRIVACY],
    },
] as const;

/**
 * 회원가입 약관 동의 컴포넌트
 *
 * - 전체 약관 동의
 * - 개별 필수 약관 동의
 * - 선택 알림 수신 동의
 * - SMS 및 이메일 개별 수신 동의
 * - 약관 전문 모달 조회
 * - 약관 버전 표시
 */
export default function TermsAgreement({
                                           consents,
                                           onChange,
                                           disabled = false,
                                       }: TermsAgreementProps) {

    /**
     * 알림 수신 동의 영역 표시 상태
     *
     * - 화면 표시용 상태
     * - DB에는 별도로 저장하지 않음
     */
    const [isNotificationAgreed, setIsNotificationAgreed] =
        useState(
            consents[CONSENT_TYPE.NOTIFICATION_SMS] ||
            consents[CONSENT_TYPE.NOTIFICATION_EMAIL]
        );

    /**
     * 약관 전문 모달 상태
     */
    const [modalType, setModalType] =
        useState<TermsModalType | null>(null);

    /**
     * 약관 전문 모달 참조
     */
    const dialogRef =
        useRef<HTMLDialogElement>(null);

    /**
     * 전체 약관 동의 여부
     *
     * - 필수 약관 모두 동의
     * - 알림 수신 동의 선택
     * - SMS 및 이메일 수신 모두 동의
     */
    const isAllAgreed =
        isNotificationAgreed &&
        Object.values(CONSENT_TYPE).every(
            (type) => consents[type]
        );

    /**
     * 전체 약관 동의 처리
     */
    function handleAllChange(checked: boolean) {
        setIsNotificationAgreed(checked);

        onChange({
            [CONSENT_TYPE.TERMS]: checked,
            [CONSENT_TYPE.PRIVACY]: checked,
            [CONSENT_TYPE.NOTIFICATION_SMS]: checked,
            [CONSENT_TYPE.NOTIFICATION_EMAIL]: checked,
        });
    }

    /**
     * 개별 약관 동의 처리
     */
    function handleConsentChange(
        type: ConsentType,
        checked: boolean
    ) {
        onChange({
            ...consents,
            [type]: checked,
        });
    }

    /**
     * 선택 알림 수신 동의 처리
     *
     * - 선택 시 SMS 및 이메일 체크박스 표시
     * - 선택 해제 시 모든 수신 동의 해제
     */
    function handleNotificationChange(
        checked: boolean
    ) {
        setIsNotificationAgreed(checked);

        if (!checked) {
            onChange({
                ...consents,
                [CONSENT_TYPE.NOTIFICATION_SMS]: false,
                [CONSENT_TYPE.NOTIFICATION_EMAIL]: false,
            });
        }
    }

    /**
     * 약관 전문 모달 열기
     */
    function handleOpenModal(
        type: TermsModalType
    ) {
        setModalType(type);
    }

    /**
     * 약관 전문 모달 닫기
     *
     * - 기존 약관 동의 상태 유지
     */
    function handleCloseModal() {
        setModalType(null);
    }

    /**
     * 약관 전문 모달 동의 처리
     *
     * - 필수 약관은 해당 항목 동의
     * - 알림 수신 동의는 선택 영역만 표시
     * - SMS 및 이메일은 개별 선택
     */
    function handleModalAgree() {
        if (!modalType || disabled) {
            return;
        }

        if (modalType === "NOTIFICATION") {
            handleNotificationChange(true);
        } else {
            handleConsentChange(modalType, true);
        }

        handleCloseModal();
    }

    /**
     * 약관 전문 모달 표시 및 닫기 처리
     *
     * - HTML dialog의 기본 모달 기능 사용
     * - 모달 외부 화면 조작 방지
     * - ESC 키를 통한 닫기 지원
     */
    useEffect(() => {
        const dialog = dialogRef.current;

        if (!dialog) {
            return;
        }

        if (modalType !== null) {
            if (!dialog.open) {
                dialog.showModal();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [modalType]);

    /**
     * 모달에 표시할 약관 전문 목록
     *
     * - 필수 약관은 해당 약관만 표시
     * - 알림 수신 동의는 SMS 및 이메일 약관 표시
     */
    const modalTerms =
        modalType === "NOTIFICATION"
            ? [
                TERMS_CONTENT[CONSENT_TYPE.NOTIFICATION_SMS],
                TERMS_CONTENT[CONSENT_TYPE.NOTIFICATION_EMAIL],
            ]
            : modalType !== null
                ? [TERMS_CONTENT[modalType]]
                : [];

    /**
     * 약관 전문 모달 제목
     */
    const modalTitle =
        modalType === "NOTIFICATION"
            ? "알림 수신 동의"
            : modalType !== null
                ? CONSENT_NAME[modalType]
                : "";

    return (
        <section className="space-y-4">

            {/* 약관 동의 제목 */}
            <h3 className="border-b border-slate-200 pb-3 font-semibold text-slate-800">
                약관 동의
            </h3>

            {/* 개발용 약관 안내 */}
            <p className="text-xs text-amber-700">
                현재 약관은 개발용 초안이며,
                실제 운영 전 검토 및 확정이 필요합니다.
            </p>

            <div className="rounded-lg border border-slate-200">

                {/* 전체 약관 동의 */}
                <label className="flex cursor-pointer items-center gap-3 rounded-t-lg border-b border-slate-200 bg-slate-50 p-4">
                    <input
                        type="checkbox"
                        checked={isAllAgreed}
                        onChange={(event) =>
                            handleAllChange(event.target.checked)
                        }
                        disabled={disabled}
                        className="h-4 w-4 accent-blue-600"
                    />

                    <span className="text-sm font-semibold text-slate-800">
                        전체 약관에 동의합니다.
                    </span>
                </label>

                {/* 개별 약관 동의 */}
                <div className="space-y-4 p-4">

                    {/* 필수 약관 동의 */}
                    {TERMS_ITEMS.map((item) => (
                        <div
                            key={item.type}
                            className="flex items-center justify-between gap-3"
                        >
                            <label className="flex cursor-pointer items-center gap-3">
                                <input
                                    type="checkbox"
                                    checked={consents[item.type]}
                                    onChange={(event) =>
                                        handleConsentChange(
                                            item.type,
                                            event.target.checked
                                        )
                                    }
                                    disabled={disabled}
                                    className="h-4 w-4 shrink-0 accent-blue-600"
                                />

                                <span className="text-sm text-slate-700">
                                    <span
                                        className={
                                            item.required
                                                ? "mr-1 text-blue-600"
                                                : "mr-1 text-slate-500"
                                        }
                                    >
                                        [{item.required
                                        ? "필수"
                                        : "선택"}]
                                    </span>

                                    {CONSENT_NAME[item.type]}

                                    <span className="ml-1 text-xs text-slate-400">
                                        (v{CONSENT_VERSION[item.type]})
                                    </span>
                                </span>
                            </label>

                            {/* 약관 전문 보기 */}
                            <button
                                type="button"
                                onClick={() =>
                                    handleOpenModal(item.type)
                                }
                                className="shrink-0 text-xs text-slate-500 underline hover:text-blue-600"
                            >
                                전문 보기
                            </button>
                        </div>
                    ))}

                    {/* 선택 알림 수신 동의 */}
                    <div className="flex items-center justify-between gap-3">
                        <label className="flex cursor-pointer items-center gap-3">
                            <input
                                type="checkbox"
                                checked={isNotificationAgreed}
                                onChange={(event) =>
                                    handleNotificationChange(
                                        event.target.checked
                                    )
                                }
                                disabled={disabled}
                                className="h-4 w-4 shrink-0 accent-blue-600"
                            />

                            <span className="text-sm text-slate-700">
                                <span className="mr-1 text-slate-500">
                                    [선택]
                                </span>

                                알림 수신 동의
                            </span>
                        </label>

                        {/* 알림 수신 동의 전문 보기 */}
                        <button
                            type="button"
                            onClick={() =>
                                handleOpenModal("NOTIFICATION")
                            }
                            className="shrink-0 text-xs text-slate-500 underline hover:text-blue-600"
                        >
                            전문 보기
                        </button>
                    </div>

                    {/* 알림 수신 방법 선택 */}
                    {isNotificationAgreed && (
                        <div className="ml-7 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">

                            <p className="text-sm font-medium text-slate-700">
                                알림 수신 동의 (선택)
                            </p>

                            <div className="flex flex-wrap items-center gap-6">

                                {/* SMS 수신 동의 */}
                                <label className="flex cursor-pointer items-center gap-2">
                                    <input
                                        type="checkbox"
                                        checked={
                                            consents[
                                                CONSENT_TYPE.NOTIFICATION_SMS
                                                ]
                                        }
                                        onChange={(event) =>
                                            handleConsentChange(
                                                CONSENT_TYPE.NOTIFICATION_SMS,
                                                event.target.checked
                                            )
                                        }
                                        disabled={disabled}
                                        className="h-4 w-4 accent-blue-600"
                                    />

                                    <span className="text-sm text-slate-700">
                                        SMS
                                    </span>
                                </label>

                                {/* 이메일 수신 동의 */}
                                <label className="flex cursor-pointer items-center gap-2">
                                    <input
                                        type="checkbox"
                                        checked={
                                            consents[
                                                CONSENT_TYPE.NOTIFICATION_EMAIL
                                                ]
                                        }
                                        onChange={(event) =>
                                            handleConsentChange(
                                                CONSENT_TYPE.NOTIFICATION_EMAIL,
                                                event.target.checked
                                            )
                                        }
                                        disabled={disabled}
                                        className="h-4 w-4 accent-blue-600"
                                    />

                                    <span className="text-sm text-slate-700">
                                        이메일
                                    </span>
                                </label>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* 선택 약관 안내 */}
            <p className="text-xs leading-5 text-slate-500">
                알림 수신에 동의하지 않아도
                회원가입이 가능합니다.
            </p>

            {/* 약관 전문 모달 */}
            <dialog
                ref={dialogRef}
                aria-labelledby="terms-modal-title"
                onClose={handleCloseModal}
                onCancel={(event) => {
                    event.preventDefault();
                    handleCloseModal();
                }}
                className="fixed inset-0 m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-xl border-0 bg-white p-0 shadow-xl backdrop:bg-black/50"
            >
                <div className="flex max-h-[85vh] flex-col">

                    {/* 모달 제목 영역 */}
                    <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">

                        <h2
                            id="terms-modal-title"
                            className="text-lg font-semibold text-slate-900"
                        >
                            {modalTitle}
                        </h2>

                        {/* 모달 닫기 버튼 */}
                        <button
                            type="button"
                            onClick={handleCloseModal}
                            aria-label="약관 전문 닫기"
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                className="h-5 w-5"
                                aria-hidden="true"
                            >
                                <path d="M18 6 6 18" />
                                <path d="m6 6 12 12" />
                            </svg>
                        </button>
                    </div>

                    {/* 약관 전문 스크롤 영역 */}
                    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">

                        {/* 개발용 약관 안내 */}
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                            <p className="text-xs leading-5 text-amber-800">
                                현재 약관은 개발용 초안이며,
                                실제 운영 전 검토 및 확정이 필요합니다.
                            </p>
                        </div>

                        {/* 약관 전문 출력 */}
                        {modalTerms.map((terms, termsIndex) => (
                            <div
                                key={termsIndex}
                                className="space-y-5"
                            >

                                {/* 약관 제목 및 버전 */}
                                <div className="border-b border-slate-200 pb-3">
                                    <h3 className="font-semibold text-slate-800">
                                        {terms.title}
                                    </h3>

                                    <p className="mt-1 text-xs text-slate-500">
                                        버전: {terms.version}
                                    </p>
                                </div>

                                {/* 약관 조항 */}
                                {terms.sections.map(
                                    (section, sectionIndex) => (
                                        <section
                                            key={sectionIndex}
                                            className="space-y-2"
                                        >
                                            <h4 className="text-sm font-semibold text-slate-800">
                                                {section.title}
                                            </h4>

                                            {section.paragraphs.map(
                                                (
                                                    paragraph,
                                                    paragraphIndex
                                                ) => (
                                                    <p
                                                        key={paragraphIndex}
                                                        className="whitespace-pre-line text-sm leading-7 text-slate-600"
                                                    >
                                                        {paragraph}
                                                    </p>
                                                )
                                            )}
                                        </section>
                                    )
                                )}
                            </div>
                        ))}
                    </div>

                    {/* 모달 하단 버튼 영역 */}
                    <div className="flex shrink-0 justify-end gap-3 border-t border-slate-200 bg-white px-6 py-4">

                        {/* 닫기 버튼 */}
                        <button
                            type="button"
                            onClick={handleCloseModal}
                            className="rounded-lg border border-slate-300 px-5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        >
                            닫기
                        </button>

                        {/* 동의 버튼 */}
                        <button
                            type="button"
                            onClick={handleModalAgree}
                            disabled={disabled}
                            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                            동의
                        </button>
                    </div>
                </div>
            </dialog>
        </section>
    );
}