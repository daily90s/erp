"use client";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";


import {
    useEffect,
    useRef,
    useState,
    type FormEvent,
} from "react";

import { useAuth } from "@/components/providers/AuthProvider";

import AddressInput, {
    type AddressValue,
} from "@/components/common/AddressInput";

import {
    EMAIL_MAX_LENGTH,
    validateEmployeeBasicInfo,
} from "@/lib/validation";

import type {
    Profile,
    UpdateProfileInput,
} from "@/features/profile/types";

/**
 * 내 정보 API 응답 타입
 *
 * - 내 정보 조회 및 수정 응답에서 공통 사용
 */
interface ProfileResponse {
    success: boolean;
    message?: string;
    data?: Profile;
}

/**
 * 개인정보 초기 입력값
 *
 * - 개인정보 입력 상태 초기화
 * - 개인정보 미등록 사용자 처리
 * - 개인정보 수정 취소 및 저장 완료 후 초기화
 */
const EMPTY_PROFILE_INPUT: UpdateProfileInput = {
    personalEmail: "",
    postalCode: "",
    address: "",
    addressDetail: "",
};

/**
 * 내 정보 조회 항목 Props
 */
interface ProfileFieldProps {
    label: string;
    value: string | null;
}

/**
 * 내 정보 조회 항목
 *
 * - 조회 전용 정보 표시
 * - 입력란을 사용하지 않고 일반 텍스트로 표시
 * - 미등록 정보는 "-"로 표시
 * - 긴 문자열의 카드 영역 이탈 방지
 */
function ProfileField({
                          label,
                          value,
                      }: ProfileFieldProps) {

    return (
        <div className="min-w-0 space-y-1">

            <dt className="text-sm text-slate-500">
                {label}
            </dt>

            <dd className="break-words text-sm font-medium text-slate-800">
                {value || "-"}
            </dd>

        </div>
    );
}

/**
 * 사용자 프로필 아이콘
 *
 * - 별도의 프로필 이미지 등록 기능은 제공하지 않음
 * - 공통 사용자 아이콘 표시
 * - 외부 아이콘 라이브러리 추가 설치 없이 사용
 */
function ProfileAvatar() {

    return (
        <div
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600"
            aria-hidden="true"
        >
            <svg
                xmlns="http://www.w3.org/2000/svg"
                width="32"
                height="32"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <circle cx="12" cy="8" r="4" />

                <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
            </svg>
        </div>
    );
}

/**
 * 내 정보 페이지
 *
 * - 현재 로그인 사용자 인증 상태 확인
 * - 인증된 사용자 기준 내 정보 조회
 * - 사용자 변경 시 이전 개인정보 상태 제거
 * - 별도의 업무 권한 검사 없이 접근 가능
 *
 * 실제 개인정보 조회 및 수정 권한은
 * 서버 API에서 인증된 사용자 기준으로 검증합니다.
 */
export default function ProfilePage() {

    // 공통 인증 Context
    const { user, loading } = useAuth();

    // 현재 로그인 사용자 ID
    const currentUserId = user?.userId ?? null;

    return (
        <div className="management-page w-full">

            {/* 페이지 제목 */}
            <div className="page-header">

                <div>
                    <h1 className="page-title">
                        내 정보
                    </h1>

                    <p className="mt-1 text-sm text-slate-500">
                        나의 사원 정보 및 계정 보안을 관리합니다.
                    </p>
                </div>

            </div>

            {/*
                내 정보 콘텐츠 영역

                - 최대 너비 896px
                - 콘텐츠 영역 내 가운데 정렬
                - 각 카드 사이 동일한 간격 적용
                - 카드 높이는 콘텐츠에 따라 자동 조절
            */}
            <div className="mx-auto w-full max-w-4xl space-y-6">

                {/* 인증 상태 확인 중 */}
                {loading && (
                    <div
                        className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500"
                        role="status"
                    >
                        사용자 정보를 확인하는 중입니다...
                    </div>
                )}

                {/*
                    인증된 사용자에 대해서만 내 정보 화면 표시

                    사용자 ID를 key로 사용하여
                    로그인 사용자가 변경되면 기존 컴포넌트를
                    종료하고 새로운 컴포넌트를 생성합니다.

                    이전 사용자의 개인정보 및 수정 상태가
                    새로운 사용자에게 유지되지 않도록 처리합니다.
                */}
                {!loading && currentUserId !== null && (
                    <ProfileContent key={currentUserId} />
                )}

                {/* 로그인 사용자 확인 실패 */}
                {!loading && currentUserId === null && (
                    <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
                        로그인 사용자 정보를 확인할 수 없습니다.
                    </div>
                )}

            </div>

        </div>
    );
}

/**
 * 내 정보 콘텐츠
 *
 * - 사용자 프로필 표시
 * - 사원 정보 조회
 * - 개인정보 조회 및 수정
 * - 공통 개인정보 유효성 검사
 * - 공통 주소 검색 컴포넌트 연동
 * - 공통 인증 상태 재확인
 * - 비밀번호 변경 모달 연동
 * - 개인정보 수정과 비밀번호 변경 동시 작업 방지
 *
 * 로그인 사용자별로 독립적인 상태를 관리합니다.
 *
 * 비밀번호 변경 모달 및 인증 무효화 이후의
 * 로그인 화면 이동은 AuthProvider에서 담당합니다.
 */
function ProfileContent() {

    /**
     * 공통 인증 Context
     *
     * refreshUser:
     * 서버 기준 현재 사용자 인증 상태 재확인
     *
     * openPasswordChangeModal:
     * AuthProvider에서 관리하는 비밀번호 변경 모달 열기
     *
     * passwordChangeStatus:
     * 현재 비밀번호 변경 진행 상태
     */
    const {
        refreshUser,
        openPasswordChangeModal,
        passwordChangeStatus,
    } = useAuth();

    // 서버에서 조회한 내 정보
    const [profile, setProfile] =
        useState<Profile | null>(null);

    // 내 정보 조회 진행 여부
    const [loading, setLoading] = useState(true);

    // 개인정보 수정 모드 여부
    const [isEditing, setIsEditing] = useState(false);

    // 개인정보 저장 진행 여부
    const [saving, setSaving] = useState(false);

    // 개인정보 수정 입력값
    const [form, setForm] =
        useState<UpdateProfileInput>({
            ...EMPTY_PROFILE_INPUT,
        });


    useWorkspaceTabStatus({ isDirty: isEditing && profile !== null && (form.personalEmail !== (profile.personalEmail ?? "") || form.postalCode !== (profile.postalCode ?? "") || form.address !== (profile.address ?? "") || form.addressDetail !== (profile.addressDetail ?? "")), isSaving: saving });

    // 내 정보 조회 오류 메시지
    const [loadError, setLoadError] = useState("");

    // 개인정보 수정 오류 메시지
    const [formError, setFormError] = useState("");

    // 개인정보 저장 성공 메시지
    const [successMessage, setSuccessMessage] =
        useState("");

    // 내 정보 재조회 요청 번호
    const [reloadVersion, setReloadVersion] =
        useState(0);

    /**
     * 개인정보 저장 요청 상태 참조
     *
     * - React 상태가 화면에 반영되기 전
     *   연속으로 저장 요청이 발생하는 경우 차단
     */
    const savingRef = useRef(false);

    /**
     * 개인정보 저장 요청 AbortController
     *
     * - 컴포넌트 종료 시 진행 중인 요청 중단
     * - 이전 요청의 응답 반영 방지
     */
    const saveControllerRef =
        useRef<AbortController | null>(null);

    /**
     * 비밀번호 변경 진행 여부
     *
     * 비밀번호 변경 모달이 열려 있거나
     * 요청 및 완료 처리가 진행 중인 경우
     * 개인정보 수정 작업을 제한합니다.
     */
    const isPasswordChangeInProgress =
        passwordChangeStatus !== "CLOSED";

    /**
     * 비밀번호 변경 버튼 비활성화 여부
     *
     * - 내 정보 조회 중
     * - 내 정보 조회 실패
     * - 개인정보 수정 중
     * - 개인정보 저장 중
     * - 기존 비밀번호 변경 작업 진행 중
     *
     * 개인정보 수정 중 비밀번호 변경으로 인해
     * 저장하지 않은 입력값이 유실되는 것을 방지합니다.
     */
    const isPasswordChangeDisabled =
        loading ||
        profile === null ||
        loadError.length > 0 ||
        isEditing ||
        saving ||
        isPasswordChangeInProgress;

    /**
     * 내 정보 조회
     *
     * - 페이지 최초 진입 시 조회
     * - 조회 실패 후 다시 시도할 경우 재조회
     * - 개인정보 응답 캐싱 방지
     * - 인증 실패 시 공통 인증 상태 재확인
     * - 컴포넌트 종료 후 이전 응답 반영 방지
     */
    useEffect(() => {

        // 내 정보 조회 요청 제어
        const controller = new AbortController();

        async function loadProfile() {

            setLoading(true);
            setLoadError("");
            setProfile(null);

            try {

                // 내 정보 조회 API 호출
                const response = await fetch(
                    "/api/profile",
                    {
                        method: "GET",
                        credentials: "same-origin",
                        cache: "no-store",
                        signal: controller.signal,
                    }
                );

                // 종료된 요청의 응답 반영 방지
                if (controller.signal.aborted) {
                    return;
                }

                /**
                 * 로그인 인증 실패 처리
                 *
                 * - 기존 개인정보 제거
                 * - 개인정보 수정 입력값 초기화
                 * - 공통 인증 상태 재확인
                 *
                 * 페이지에서 직접 로그인 화면으로 이동하지 않고
                 * AuthProvider의 인증 실패 처리 정책을 사용합니다.
                 */
                if (response.status === 401) {

                    setProfile(null);

                    setForm({
                        ...EMPTY_PROFILE_INPUT,
                    });

                    setIsEditing(false);
                    setFormError("");
                    setSuccessMessage("");

                    /**
                     * 인증 상태 재확인
                     *
                     * 인증이 유효하지 않은 경우
                     * AuthProvider에서 기존 인증 상태를 제거하고
                     * 로그인 화면 이동 여부를 결정합니다.
                     */
                    await refreshUser();

                    /**
                     * 인증 재확인 중 컴포넌트가 종료된 경우
                     * 이전 상태를 변경하지 않습니다.
                     */
                    if (controller.signal.aborted) {
                        return;
                    }

                    /**
                     * 인증 재확인 이후에도 페이지가 유지되는 경우
                     * 기존 개인정보를 복구하지 않고
                     * 사용자에게 재조회하도록 안내합니다.
                     */
                    setLoadError(
                        "로그인 상태가 변경되었거나 확인할 수 없습니다. 다시 시도해 주세요."
                    );

                    return;
                }

                // API 응답 데이터 조회
                const result: ProfileResponse =
                    await response.json();

                // 응답 데이터 처리 중 요청이 종료된 경우
                if (controller.signal.aborted) {
                    return;
                }

                // 내 정보 조회 실패 처리
                if (
                    !response.ok ||
                    !result.success ||
                    !result.data
                ) {
                    throw new Error(
                        result.message ||
                        "내 정보를 조회하지 못했습니다."
                    );
                }

                // 조회 완료된 내 정보 저장
                setProfile(result.data);

            } catch (error) {

                // 종료된 요청의 오류는 처리하지 않음
                if (controller.signal.aborted) {
                    return;
                }

                // 조회 실패 시 기존 개인정보 제거
                setProfile(null);

                setLoadError(
                    error instanceof Error
                        ? error.message
                        : "내 정보 조회 중 오류가 발생했습니다."
                );

            } finally {

                // 현재 요청에 대해서만 로딩 상태 변경
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        }

        void loadProfile();

        return () => {

            // 컴포넌트 종료 또는 재조회 시 이전 요청 중단
            controller.abort();
        };

    }, [
        refreshUser,
        reloadVersion,
    ]);

    /**
     * 컴포넌트 종료 시 개인정보 저장 요청 처리
     *
     * - 진행 중인 저장 요청 중단
     * - 이전 컴포넌트의 응답 반영 방지
     *
     * 클라이언트 요청 중단이 서버에서 이미 실행된
     * DB 트랜잭션의 취소를 보장하는 것은 아닙니다.
     */
    useEffect(() => {

        return () => {

            saveControllerRef.current?.abort();

            saveControllerRef.current = null;
        };

    }, []);

    /**
     * 개인정보 수정 모드 전환
     *
     * - 서버에서 조회한 개인정보를 입력값으로 복사
     * - null 값은 빈 문자열로 변환
     * - 기존 오류 및 성공 메시지 초기화
     * - 비밀번호 변경 진행 중 수정 방지
     *
     * 원본 조회 데이터는 수정하지 않습니다.
     */
    function handleStartEdit() {

        if (
            !profile ||
            savingRef.current ||
            isPasswordChangeInProgress
        ) {
            return;
        }

        setForm({
            personalEmail: profile.personalEmail ?? "",
            postalCode: profile.postalCode ?? "",
            address: profile.address ?? "",
            addressDetail: profile.addressDetail ?? "",
        });

        setFormError("");
        setSuccessMessage("");
        setIsEditing(true);
    }

    /**
     * 개인정보 수정 취소
     *
     * - 수정 중인 입력값 제거
     * - 기존 서버 조회 데이터 유지
     * - 개인정보 조회 모드로 전환
     * - 공통 주소 컴포넌트 종료
     *
     * 저장 중에는 수정 취소를 허용하지 않습니다.
     */
    function handleCancelEdit() {

        if (
            savingRef.current ||
            isPasswordChangeInProgress
        ) {
            return;
        }

        setForm({
            ...EMPTY_PROFILE_INPUT,
        });

        setFormError("");
        setIsEditing(false);
    }

    /**
     * 개인 이메일 입력값 변경
     *
     * @param personalEmail 개인 이메일
     */
    function handleEmailChange(
        personalEmail: string
    ) {

        if (
            savingRef.current ||
            isPasswordChangeInProgress
        ) {
            return;
        }

        setForm((previous) => ({
            ...previous,
            personalEmail,
        }));

        setFormError("");
    }

    /**
     * 공통 주소 컴포넌트 변경값 처리
     *
     * - 우편번호 반영
     * - 기본 주소 반영
     * - 상세 주소 반영
     * - 기존 개인 이메일 유지
     *
     * @param value 변경된 주소 정보
     */
    function handleAddressChange(
        value: AddressValue
    ) {

        if (
            savingRef.current ||
            isPasswordChangeInProgress
        ) {
            return;
        }

        setForm((previous) => ({
            ...previous,
            postalCode: value.postalCode,
            address: value.address,
            addressDetail: value.addressDetail,
        }));

        setFormError("");
    }

    /**
     * 주소 검색 오류 처리
     *
     * @param message 주소 검색 오류 메시지
     */
    function handleAddressError(
        message: string
    ) {

        if (
            savingRef.current ||
            isPasswordChangeInProgress
        ) {
            return;
        }

        setFormError(message);
    }

    /**
     * 개인정보 저장
     *
     * - 중복 저장 요청 차단
     * - 비밀번호 변경 진행 중 저장 요청 차단
     * - 공통 개인정보 유효성 검사
     * - 검증 및 정규화된 개인정보만 서버에 전달
     * - 인증 실패 시 공통 인증 상태 재확인
     * - 저장 성공 시 최신 내 정보 반영
     * - 일반적인 저장 실패 시 기존 입력값 유지
     *
     * 사용자 ID 및 사원 ID는 서버에 전달하지 않습니다.
     */
    async function handleSaveProfile(
        event: FormEvent<HTMLFormElement>
    ) {

        event.preventDefault();

        /**
         * 수정 모드 및 중복 저장 요청 확인
         */
        if (
            !profile ||
            !isEditing ||
            savingRef.current ||
            isPasswordChangeInProgress
        ) {
            return;
        }

        setFormError("");
        setSuccessMessage("");

        /**
         * 공통 개인정보 유효성 검사
         *
         * 회원가입 및 내 정보 수정에서
         * 동일한 검증 정책을 적용합니다.
         */
        let validatedForm: UpdateProfileInput;

        try {

            validatedForm =
                validateEmployeeBasicInfo(form);

        } catch (error) {

            setFormError(
                error instanceof Error
                    ? error.message
                    : "개인정보를 확인해 주세요."
            );

            return;
        }

        // 중복 저장 요청 차단
        savingRef.current = true;

        setSaving(true);

        // 현재 저장 요청 제어
        const controller = new AbortController();

        saveControllerRef.current = controller;

        try {

            /**
             * 개인정보 수정 API 호출
             *
             * 허용된 개인정보 항목만 전달합니다.
             *
             * - 개인 이메일
             * - 우편번호
             * - 기본 주소
             * - 상세 주소
             */
            const response = await fetch(
                "/api/profile",
                {
                    method: "PUT",
                    credentials: "same-origin",
                    cache: "no-store",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(validatedForm),
                    signal: controller.signal,
                }
            );

            // 종료된 요청의 응답 반영 방지
            if (controller.signal.aborted) {
                return;
            }

            /**
             * 로그인 인증 실패 처리
             *
             * - 기존 개인정보 및 수정 입력값 제거
             * - 개인정보 수정 모드 종료
             * - 기존 오류 및 성공 메시지 제거
             * - 공통 인증 상태 재확인
             *
             * 인증 무효화 및 로그인 화면 이동 여부는
             * AuthProvider에서 처리합니다.
             */
            if (response.status === 401) {

                setProfile(null);

                setForm({
                    ...EMPTY_PROFILE_INPUT,
                });

                setIsEditing(false);
                setFormError("");
                setSuccessMessage("");

                /**
                 * 현재 사용자 인증 상태 재확인
                 */
                await refreshUser();

                /**
                 * 인증 재확인 과정에서 컴포넌트가
                 * 종료된 경우 이전 상태를 변경하지 않습니다.
                 */
                if (controller.signal.aborted) {
                    return;
                }

                /**
                 * 인증 재확인 이후에도 페이지가 유지되는 경우
                 * 개인정보를 다시 조회하도록 안내합니다.
                 *
                 * 인증 실패 이전의 개인정보 수정 요청은
                 * 자동으로 다시 실행하지 않습니다.
                 */
                setLoadError(
                    "로그인 상태가 변경되었거나 확인할 수 없습니다. 다시 시도해 주세요."
                );

                return;
            }

            // 개인정보 수정 API 응답 조회
            const result: ProfileResponse =
                await response.json();

            // 종료된 요청의 응답 반영 방지
            if (controller.signal.aborted) {
                return;
            }

            // 개인정보 수정 실패 처리
            if (
                !response.ok ||
                !result.success ||
                !result.data
            ) {
                throw new Error(
                    result.message ||
                    "개인정보를 수정하지 못했습니다."
                );
            }

            /**
             * 수정 완료된 내 정보 반영
             *
             * PUT API에서 반환된 최신 데이터를 사용하므로
             * 별도의 GET API 재호출은 수행하지 않습니다.
             */
            setProfile(result.data);

            // 수정 입력값 초기화
            setForm({
                ...EMPTY_PROFILE_INPUT,
            });

            // 개인정보 조회 모드 전환
            setIsEditing(false);

            // 저장 성공 메시지 표시
            setSuccessMessage(
                result.message ||
                "개인정보가 저장되었습니다."
            );

        } catch (error) {

            // 종료된 요청의 오류는 처리하지 않음
            if (controller.signal.aborted) {
                return;
            }

            /**
             * 개인정보 수정 실패 처리
             *
             * 인증 실패로 기존 개인정보가 제거된 경우에는
             * 수정 입력값을 복구하지 않습니다.
             *
             * 일반적인 수정 실패는 기존 수정 모드 및
             * 입력값을 유지합니다.
             */
            setFormError(
                error instanceof Error
                    ? error.message
                    : "개인정보 수정 중 오류가 발생했습니다."
            );

        } finally {

            /**
             * 현재 저장 요청에 대해서만 상태 초기화
             *
             * 이전 요청이 새로운 요청의 상태를
             * 변경하지 않도록 처리합니다.
             */
            if (
                saveControllerRef.current === controller
            ) {

                saveControllerRef.current = null;

                savingRef.current = false;

                if (!controller.signal.aborted) {
                    setSaving(false);
                }
            }
        }
    }

    /**
     * 비밀번호 변경 모달 열기
     *
     * - 내 정보 조회 완료 여부 확인
     * - 개인정보 수정 및 저장 진행 여부 확인
     * - 기존 비밀번호 변경 진행 여부 확인
     * - AuthProvider의 공통 모달 열기 함수 호출
     *
     * 개인정보 저장 요청의 경우 React 상태뿐만 아니라
     * savingRef를 함께 확인하여 상태 반영 이전의
     * 중복 작업도 방지합니다.
     *
     * 최종 모달 열기 가능 여부는
     * AuthProvider에서 다시 확인합니다.
     */
    function handleOpenPasswordChangeModal() {

        if (
            isPasswordChangeDisabled ||
            savingRef.current
        ) {
            return;
        }

        openPasswordChangeModal();
    }

    /**
     * 내 정보 조회 중 화면
     */
    if (loading) {

        return (
            <div
                className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500"
                role="status"
            >
                내 정보를 불러오는 중입니다...
            </div>
        );
    }

    /**
     * 내 정보 조회 실패 화면
     */
    if (loadError) {

        return (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 text-center">

                <p
                    className="text-sm text-red-600"
                    role="alert"
                >
                    {loadError}
                </p>

                <button
                    type="button"
                    onClick={() =>
                        setReloadVersion(
                            (previous) => previous + 1
                        )
                    }
                    disabled={
                        saving ||
                        isPasswordChangeInProgress
                    }
                    className="btn-secondary disabled:opacity-50"
                >
                    다시 시도
                </button>

            </div>
        );
    }

    /**
     * 조회된 내 정보가 없는 경우
     *
     * 인증 실패 이후에도 기존 개인정보를
     * 표시하지 않습니다.
     */
    if (!profile) {
        return null;
    }

    return (
        <>
            {/*
                상단 사용자 프로필 카드

                - 사용자 아이콘
                - 사원명
                - 소속 부서
                - 사번
                - 재직 상태
            */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">

                <div className="flex items-center gap-4">

                    {/* 사용자 아이콘 */}
                    <ProfileAvatar />

                    {/* 사용자 기본 정보 */}
                    <div className="min-w-0 flex-1">

                        <h2 className="break-words text-xl font-semibold text-slate-900">
                            {profile.employeeName}
                        </h2>

                        <p className="mt-1 break-words text-sm text-slate-500">
                            {profile.departmentName}
                            {" · "}
                            {profile.employeeNumber}
                        </p>

                    </div>

                    {/* 재직 상태 */}
                    <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                        {profile.employmentStatus}
                    </span>

                </div>

            </section>

            {/*
                사원 정보 카드

                - 인사 관리에서 등록한 사원 정보
                - 모든 항목 조회 전용
                - 2열 배치
                - 개인정보 수정 모드에서도 변경 불가
            */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">

                {/* 카드 제목 */}
                <div className="flex items-center justify-between border-b border-slate-200 pb-4">

                    <h2 className="text-base font-semibold text-slate-900">
                        사원 정보
                    </h2>

                    <span className="flex items-center gap-1 text-xs text-slate-500">

                        {/* 조회 전용 자물쇠 아이콘 */}
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <rect
                                x="5"
                                y="11"
                                width="14"
                                height="10"
                                rx="2"
                            />

                            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                        </svg>

                        조회 전용

                    </span>

                </div>

                {/* 사원 정보 조회 항목 */}
                <dl className="grid grid-cols-2 gap-x-8 gap-y-5 py-5">

                    <ProfileField
                        label="사번"
                        value={profile.employeeNumber}
                    />

                    <ProfileField
                        label="사원명"
                        value={profile.employeeName}
                    />

                    <ProfileField
                        label="소속 부서"
                        value={profile.departmentName}
                    />

                    <ProfileField
                        label="입사일"
                        value={profile.hireDate}
                    />

                    <ProfileField
                        label="생년월일"
                        value={profile.birthDate}
                    />

                    <ProfileField
                        label="휴대전화 번호"
                        value={profile.mobilePhone}
                    />

                </dl>

                {/* 사원 정보 변경 안내 */}
                <div className="rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-500">
                    사원 정보 변경이 필요한 경우 인사 담당자에게 문의해 주세요.
                </div>

            </section>

            {/*
                개인정보 카드

                - 개인 이메일
                - 우편번호
                - 기본 주소
                - 상세 주소

                기본 상태에서는 일반 텍스트로 표시하며,
                수정 모드에서만 입력 컴포넌트를 표시합니다.
            */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">

                {/* 카드 제목 및 수정 버튼 */}
                <div className="flex items-center justify-between border-b border-slate-200 pb-4">

                    <h2 className="text-base font-semibold text-slate-900">
                        개인정보
                    </h2>

                    {!isEditing && (
                        <button
                            type="button"
                            onClick={handleStartEdit}
                            disabled={
                                saving ||
                                isPasswordChangeInProgress
                            }
                            className="btn-secondary disabled:opacity-50"
                        >
                            수정
                        </button>
                    )}

                </div>

                {/* 개인정보 저장 성공 안내 */}
                {successMessage && (
                    <div
                        className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
                        role="status"
                    >
                        {successMessage}
                    </div>
                )}

                {isEditing ? (

                    /**
                     * 개인정보 수정 모드
                     *
                     * 공통 검증 함수에서 오류 메시지를
                     * 일관되게 처리하도록 noValidate를 적용합니다.
                     */
                    <form
                        onSubmit={handleSaveProfile}
                        noValidate
                        className="space-y-5 pt-5"
                    >

                        {/* 개인 이메일 입력 */}
                        <div className="form-field">

                            <label
                                htmlFor="profile-personal-email"
                                className="form-label"
                            >
                                개인 이메일

                                <span className="ml-1 text-red-500">
                                    *
                                </span>

                            </label>

                            <input
                                id="profile-personal-email"
                                type="email"
                                autoComplete="email"
                                value={form.personalEmail}
                                maxLength={EMAIL_MAX_LENGTH}
                                required
                                disabled={
                                    saving ||
                                    isPasswordChangeInProgress
                                }
                                onChange={(event) =>
                                    handleEmailChange(
                                        event.target.value
                                    )
                                }
                                placeholder="개인 이메일을 입력하세요"
                                className="form-input disabled:bg-slate-100"
                            />

                        </div>

                        {/*
                            공통 주소 입력 컴포넌트

                            - 우편번호 검색
                            - 기본 주소 선택
                            - 상세 주소 입력
                            - 주소 입력 초기화
                            - 저장 및 비밀번호 변경 중 입력 비활성화
                        */}
                        <AddressInput
                            value={{
                                postalCode: form.postalCode,
                                address: form.address,
                                addressDetail: form.addressDetail,
                            }}
                            onChange={handleAddressChange}
                            onError={handleAddressError}
                            disabled={
                                saving ||
                                isPasswordChangeInProgress
                            }
                            required
                        />

                        {/* 개인정보 수정 오류 안내 */}
                        {formError && (
                            <div
                                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
                                role="alert"
                            >
                                {formError}
                            </div>
                        )}

                        {/* 개인정보 수정 하단 버튼 */}
                        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">

                            <button
                                type="button"
                                onClick={handleCancelEdit}
                                disabled={
                                    saving ||
                                    isPasswordChangeInProgress
                                }
                                className="btn-secondary disabled:opacity-50"
                            >
                                취소
                            </button>

                            <button
                                type="submit"
                                disabled={
                                    saving ||
                                    isPasswordChangeInProgress
                                }
                                className="btn-primary disabled:opacity-50"
                            >
                                {saving
                                    ? "저장 중..."
                                    : "저장"}
                            </button>

                        </div>

                    </form>

                ) : (

                    /**
                     * 개인정보 조회 모드
                     *
                     * 입력란을 표시하지 않고
                     * 조회된 개인정보만 표시합니다.
                     */
                    <dl className="space-y-5 pt-5">

                        {/* 개인 이메일 */}
                        <ProfileField
                            label="개인 이메일"
                            value={profile.personalEmail}
                        />

                        {/* 주소 */}
                        <div className="min-w-0 space-y-1">

                            <dt className="text-sm text-slate-500">
                                주소
                            </dt>

                            <dd className="space-y-1 break-words text-sm font-medium text-slate-800">

                                {profile.address ? (
                                    <>
                                        <p>
                                            {profile.postalCode &&
                                                `(${profile.postalCode}) `}
                                            {profile.address}
                                        </p>

                                        {profile.addressDetail && (
                                            <p>
                                                {profile.addressDetail}
                                            </p>
                                        )}
                                    </>
                                ) : (
                                    <p>-</p>
                                )}

                            </dd>

                        </div>

                    </dl>

                )}

            </section>

            {/*
                계정 보안 카드

                - 비밀번호 변경 기능 제공
                - 로그인 ID 및 비밀번호 정보 표시 제외
                - AuthProvider 공통 비밀번호 변경 모달 연동
                - 개인정보 수정 및 저장 중 비밀번호 변경 방지

                비밀번호 입력값 및 변경 요청 상태는
                내 정보 페이지에서 직접 관리하지 않습니다.
            */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">

                {/* 카드 제목 */}
                <div className="border-b border-slate-200 pb-4">

                    <h2 className="text-base font-semibold text-slate-900">
                        계정 보안
                    </h2>

                </div>

                {/* 비밀번호 변경 영역 */}
                <div className="flex items-center justify-between gap-4 pt-5">

                    <div className="min-w-0 flex-1">

                        <p className="text-sm font-medium text-slate-800">
                            비밀번호
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                            안전한 계정 관리를 위해 비밀번호를 변경할 수 있습니다.
                        </p>

                        {/*
                            개인정보 수정 중 비밀번호 변경 제한 안내

                            개인정보 저장 또는 수정 취소 이후
                            비밀번호 변경 기능을 사용할 수 있습니다.
                        */}
                        {isEditing && (
                            <p className="mt-2 text-xs text-amber-600">
                                개인정보 수정을 완료하거나 취소한 후 비밀번호를 변경해 주세요.
                            </p>
                        )}

                    </div>

                    {/* 공통 비밀번호 변경 모달 열기 */}
                    <button
                        type="button"
                        onClick={handleOpenPasswordChangeModal}
                        disabled={isPasswordChangeDisabled}
                        className="btn-secondary shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        비밀번호 변경
                    </button>

                </div>

            </section>

        </>
    );
}
