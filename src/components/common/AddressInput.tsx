"use client";

import { useId, useRef, useState, useLayoutEffect } from "react";
import Script from "next/script";
import { ADDRESS_DETAIL_MAX_LENGTH } from "@/lib/validation";

/**
 * 주소 입력 데이터 타입
 */
export interface AddressValue {
    postalCode: string;
    address: string;
    addressDetail: string;
}

/**
 * 주소 입력 컴포넌트 Props
 *
 * - value: 현재 주소 입력 정보
 * - onChange: 주소 입력 정보 변경 처리
 * - onError: 주소 검색 오류 처리
 * - disabled: 주소 입력 비활성화 여부
 * - required: 필수 입력 여부
 */
interface AddressInputProps {
    value: AddressValue;
    onChange: (value: AddressValue) => void;
    onError: (message: string) => void;
    disabled?: boolean;
    required?: boolean;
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
 * 공통 주소 입력 컴포넌트
 *
 * - 주소 검색 API 스크립트 로딩
 * - 우편번호 및 기본 주소 검색
 * - 상세 주소 입력
 * - 주소 입력 초기화
 * - 이전 주소 검색 결과 반영 방지
 * - 비활성화 상태 관리
 * - 회원가입 및 내 정보 수정 화면에서 공통 사용
 *
 * 주소 입력 상태는 부모 컴포넌트에서 관리하며,
 * 변경된 주소 정보는 onChange를 통해 전달합니다.
 */
export default function AddressInput({
                                         value,
                                         onChange,
                                         onError,
                                         disabled = false,
                                         required = false,
                                     }: AddressInputProps) {
    /**
     * 주소 입력 요소 고유 ID
     *
     * - 동일한 화면에서 여러 주소 입력 컴포넌트를
     *   사용하더라도 ID가 중복되지 않도록 처리
     */
    const inputId = useId();

    /**
     * 상세 주소 입력 요소 참조
     *
     * - 주소 검색 완료 후 상세 주소 입력란으로
     *   포커스 이동
     */
    const addressDetailRef =
        useRef<HTMLInputElement>(null);

    /**
     * 주소 검색 요청 구분
     *
     * - 이전 주소 검색 결과 반영 방지
     */
    const addressSearchVersion = useRef(0);

    /**
     * 주소 검색 API 로딩 상태
     */
    const [isPostcodeReady, setIsPostcodeReady] =
        useState(false);
    const [focusVersion, setFocusVersion] = useState<number | null>(null);

    // 주소 상태가 DOM에 반영된 이후 상세 주소에 포커스를 이동합니다.
    useLayoutEffect(() => {
        if (!disabled && value.address && focusVersion !== null &&
            focusVersion === addressSearchVersion.current) {
            addressDetailRef.current?.focus();
        }
    }, [disabled, value.address, focusVersion]);

    /**
     * 주소 입력 비활성화 및 컴포넌트 종료 처리
     *
     * - 비활성화 시 이전 주소 검색 요청 무효화
     * - 컴포넌트 종료 후 주소 검색 결과 반영 방지
     */
    useLayoutEffect(() => {
        return () => {
            addressSearchVersion.current++;
        };
    }, [disabled]);

    /**
     * 주소 검색 처리
     *
     * - 우편번호 검색 팝업 호출
     * - 선택한 우편번호 및 기본 주소 반영
     * - 기존 상세 주소 초기화
     */
    function handleSearchAddress() {
        if (disabled) return;

        const searchVersion =
            ++addressSearchVersion.current;

        const postcodeWindow =
            window as PostcodeWindow;

        /**
         * 주소 검색 API 사용 가능 여부 확인
         */
        if (!postcodeWindow.daum?.Postcode) {
            onError(
                "주소 검색 서비스를 불러올 수 없습니다."
            );
            return;
        }

        onError("");

        try {
            new postcodeWindow.daum.Postcode({
                oncomplete: (data) => {
                    /**
                     * 이전 주소 검색 결과 반영 방지
                     */
                    if (
                        searchVersion !==
                        addressSearchVersion.current
                    ) {
                        return;
                    }

                    /**
                     * 선택한 주소 정보 전달
                     *
                     * - 주소 변경 시 기존 상세 주소 초기화
                     */
                    onChange({
                        postalCode: data.zonecode,
                        address: data.address,
                        addressDetail: "",
                    });

                    /**
                     * 상세 주소 입력란 포커스 이동
                     *
                     * - 부모 컴포넌트의 주소 상태 변경 및
                     *   입력란 활성화 이후 포커스 처리
                     */
                    setFocusVersion(searchVersion);
                },
            }).open();

        } catch {
            onError(
                "주소 검색 서비스를 실행할 수 없습니다."
            );
        }
    }

    /**
     * 상세 주소 변경 처리
     *
     * - 기존 우편번호 및 기본 주소 유지
     * - 상세 주소만 변경
     */
    function handleAddressDetailChange(
        addressDetail: string
    ) {
        if (disabled) return;

        onChange({
            ...value,
            addressDetail,
        });
    }

    /**
     * 주소 입력 초기화
     *
     * - 이전 주소 검색 요청 무효화
     * - 우편번호 및 기본 주소 초기화
     * - 상세 주소 초기화
     */
    function handleClearAddress() {
        if (disabled) return;

        addressSearchVersion.current++;

        onChange({
            postalCode: "",
            address: "",
            addressDetail: "",
        });
    }

    return (
        <div className="space-y-3">
            <Script
                src="https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js"
                strategy="afterInteractive"
                onReady={() => setIsPostcodeReady(true)}
                onError={() => {
                    setIsPostcodeReady(false);
                    onError("주소 검색 서비스를 불러올 수 없습니다.");
                }}
            />

            <label
                htmlFor={`${inputId}-postalCode`}
                className="block text-sm font-medium text-slate-700"
            >
                주소
                {required && (
                    <span className="ml-1 text-red-500">*</span>
                )}
            </label>

            {/* 우편번호 검색 */}
            <div className="flex gap-2">
                <input
                    id={`${inputId}-postalCode`}
                    type="text"
                    autoComplete="postal-code"
                    value={value.postalCode}
                    placeholder="우편번호"
                    readOnly
                    aria-required={required}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
                />

                <button
                    type="button"
                    onClick={handleSearchAddress}
                    disabled={
                        disabled ||
                        !isPostcodeReady
                    }
                    className="shrink-0 rounded-lg border border-blue-600 px-4 text-sm font-medium text-blue-600 transition hover:bg-blue-50 disabled:opacity-50"
                >
                    주소 검색
                </button>
            </div>

            {/* 기본 주소 */}
            <input
                id={`${inputId}-address`}
                aria-label="기본 주소"
                type="text"
                autoComplete="address-line1"
                value={value.address}
                placeholder="기본 주소"
                readOnly
                aria-required={required}
                className="w-full rounded-lg border border-slate-200 bg-slate-100 px-4 py-3 text-slate-600 outline-none"
            />

            {/* 상세 주소 */}
            <input
                ref={addressDetailRef}
                id={`${inputId}-addressDetail`}
                aria-label="상세 주소"
                type="text"
                autoComplete="address-line2"
                value={value.addressDetail}
                onChange={(event) =>
                    handleAddressDetailChange(
                        event.target.value
                    )
                }
                placeholder="상세 주소를 입력하세요"
                maxLength={ADDRESS_DETAIL_MAX_LENGTH}
                required={required}
                disabled={
                    disabled || !value.address
                }
                className="w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 outline-none focus:border-blue-500 disabled:bg-slate-50"
            />

            {value.address && (
                <button
                    type="button"
                    onClick={handleClearAddress}
                    disabled={disabled}
                    className="text-xs text-slate-500 underline hover:text-slate-700"
                >
                    주소 입력 초기화
                </button>
            )}
        </div>
    );
}
