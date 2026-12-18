"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";

import { useRouter } from "next/navigation";
import type { SidebarMenu } from "@/features/permissions/effective/types";
import { useEvent } from "@/components/providers/EventProvider";
import { ERP_EVENT_TYPES } from "@/lib/events/types";

import ChangePasswordModal, {
    type PasswordChangeResult,
} from "@/components/auth/ChangePasswordModal";

import PasswordChangeCompleteModal
    from "@/components/auth/PasswordChangeCompleteModal";

/**
 * 사용자 정보 조회 설정
 *
 * - 사용자 정보 조회 제한 시간: 10초
 * - 사용자 인증 및 권한 재확인 주기: 60초
 *
 * 실시간 권한 변경 또는 인증 무효화 이벤트가
 * 누락되더라도 주기적인 사용자 정보 조회를 통해
 * 최신 인증 상태 및 권한 정보를 반영합니다.
 */
const USER_REQUEST_TIMEOUT = 10000;
const USER_REFRESH_INTERVAL = 60000;

/**
 * 비밀번호 변경 결과 확인 불가 안내 메시지
 *
 * 비밀번호 변경 요청이 서버에서 완료되었는지
 * 확인할 수 없는 경우 사용합니다.
 *
 * 기존 인증 상태를 복구하지 않고
 * 로그인 화면으로 이동하도록 처리합니다.
 */
const PASSWORD_CHANGE_UNKNOWN_RESULT_MESSAGE =
    "비밀번호 변경 결과를 확인할 수 없습니다. 다시 로그인하여 확인해 주세요.";

/**
 * 비밀번호 변경 후 인증 확인 실패 안내 메시지
 *
 * 비밀번호 변경 요청 이후 현재 사용자 인증 상태를
 * 정상적으로 확인할 수 없는 경우 사용합니다.
 */
const PASSWORD_CHANGE_AUTH_CHECK_FAILED_MESSAGE =
    "현재 로그인 상태를 확인할 수 없습니다. 다시 로그인해 주세요.";

/**
 * 현재 로그인 사용자 정보
 * GET /api/auth/current-user 응답 데이터
 */
export interface CurrentUser {

    // 사용자와 연결된 사원 정보
    userId: number;
    employeeId: number;
    employeeName: string;
    employeeNumber: string;
    departmentName: string;

    // 사용자의 유효 권한 코드 목록
    roles: string[];
    canAccessSystemManagement: boolean;

    // 접근 가능한 메뉴 코드 목록
    menus: string[];

    // 실행 가능한 상세 기능 권한 코드 목록
    permissions: string[];

    // 사이드바 구성용 메뉴 계층 정보
    sidebarMenus: SidebarMenu[];
}

/**
 * 비밀번호 변경 진행 상태
 *
 * CLOSED:
 * 비밀번호 변경 모달이 닫힌 상태입니다.
 *
 * EDITING:
 * 비밀번호 변경 모달에서 입력값을 수정하는 상태입니다.
 *
 * SUBMITTING:
 * 비밀번호 변경 API 요청 및 인증 후속 처리가
 * 진행 중인 상태입니다.
 *
 * COMPLETED:
 * 비밀번호 변경이 성공하여 완료 안내 모달을
 * 표시하고 사용자 확인을 기다리는 상태입니다.
 */
export type PasswordChangeStatus =
    | "CLOSED"
    | "EDITING"
    | "SUBMITTING"
    | "COMPLETED";

/**
 * 사용자 인증 확인 결과
 *
 * AUTHENTICATED:
 * 현재 사용자 인증이 정상적으로 확인된 상태입니다.
 *
 * UNAUTHORIZED:
 * 서버에서 HTTP 401 응답을 반환하여
 * 기존 인증이 유효하지 않은 상태입니다.
 *
 * UNKNOWN:
 * 서버 오류, 네트워크 오류 또는 응답 데이터 오류로
 * 현재 인증 상태를 확인할 수 없는 상태입니다.
 *
 * CANCELLED:
 * Provider 종료 또는 기존 조회 작업 무효화로
 * 사용자 정보 조회가 취소된 상태입니다.
 */
type UserAuthenticationResult =
    | "AUTHENTICATED"
    | "UNAUTHORIZED"
    | "UNKNOWN"
    | "CANCELLED";

/**
 * 공통 인증 Context 데이터 타입
 */
interface AuthContextType {
    user: CurrentUser | null;

    loading: boolean;

    hasRole: (roleCode: string) => boolean;

    hasMenu: (menuCode: string) => boolean;

    hasPermission: (
        permissionCode: string
    ) => boolean;

    hasPermissions: (
        permissionCodes: string[]
    ) => boolean;

    refreshUser: () => Promise<void>;

    /**
     * 비밀번호 변경 모달 열기
     */
    openPasswordChangeModal: () => void;

    /**
     * 현재 비밀번호 변경 진행 상태
     */
    passwordChangeStatus: PasswordChangeStatus;

    /**
     * 로그인 화면 이동 보류 여부
     *
     * 비밀번호 변경 요청 및 완료 안내 과정에서
     * PagePermissionGuard가 독립적으로 로그인 화면으로
     * 이동하지 않도록 하기 위해 사용합니다.
     *
     * 인증 검사 자체를 생략하기 위한 상태가 아닙니다.
     */
    isLoginRedirectDeferred: boolean;
}

/**
 * 사용자 정보 조회 작업 관리 타입
 *
 * generation:
 * 현재 Provider Effect의 실행 세대입니다.
 *
 * promise:
 * 진행 중인 사용자 정보 조회 작업입니다.
 *
 * pending:
 * 현재 조회 중 추가 갱신 요청이 발생했는지
 * 확인하기 위한 상태입니다.
 *
 * controller:
 * 현재 진행 중인 사용자 정보 조회 요청을
 * 취소하기 위한 AbortController입니다.
 *
 * timeoutTimer:
 * 사용자 정보 조회 제한 시간 타이머입니다.
 */
interface UserRefreshTask {
    generation: number;

    promise: Promise<void>;

    pending: boolean;

    controller: AbortController | null;

    timeoutTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * 비밀번호 변경 후속 인증 확인 작업
 *
 * 일반 사용자 정보 갱신 작업과 구분하여
 * 비밀번호 변경 결과에 따른 최신 인증 상태를
 * 독립적으로 확인하기 위해 사용합니다.
 *
 * @property generation Provider Effect 실행 세대
 * @property controller 요청 취소 객체
 * @property timeoutTimer 요청 제한 시간 타이머
 */
interface PasswordChangeAuthCheckTask {
    generation: number;

    controller: AbortController;

    timeoutTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * 공통 인증 Context
 */
const AuthContext =
    createContext<AuthContextType | null>(null);

/**
 * 문자열 배열 유효성 검사
 *
 * 외부 API 응답에서 전달받은 배열의
 * 모든 요소가 문자열인지 확인합니다.
 *
 * @param value 검사할 데이터
 * @returns 문자열 배열 여부
 */
function isStringArray(
    value: unknown
): value is string[] {

    return (
        Array.isArray(value) &&
        value.every(
            (item) => typeof item === "string"
        )
    );
}

/**
 * 현재 로그인 사용자 정보 기본 구조 검사
 *
 * TypeScript 타입 선언은 실제 HTTP 응답 데이터의
 * 유효성을 보장하지 않으므로 필수 속성을 검사합니다.
 *
 * 사이드바 메뉴의 내부 계층 구조에 대한
 * 상세 검증은 기존 메뉴 응답 구조를 사용합니다.
 *
 * @param value 검사할 사용자 정보
 * @returns 사용자 정보 기본 구조 일치 여부
 */
function isCurrentUser(
    value: unknown
): value is CurrentUser {

    if (
        typeof value !== "object" ||
        value === null ||
        Array.isArray(value)
    ) {
        return false;
    }

    return (
        "userId" in value &&
        typeof value.userId === "number" &&
        Number.isSafeInteger(value.userId) &&
        value.userId > 0 &&

        "employeeId" in value &&
        typeof value.employeeId === "number" &&
        Number.isSafeInteger(value.employeeId) &&
        value.employeeId > 0 &&

        "employeeName" in value &&
        typeof value.employeeName === "string" &&

        "employeeNumber" in value &&
        typeof value.employeeNumber === "string" &&

        "departmentName" in value &&
        typeof value.departmentName === "string" &&

        "roles" in value &&
        isStringArray(value.roles) &&

        "canAccessSystemManagement" in value &&
        typeof value.canAccessSystemManagement === "boolean" &&

        "menus" in value &&
        isStringArray(value.menus) &&

        "permissions" in value &&
        isStringArray(value.permissions) &&

        "sidebarMenus" in value &&
        Array.isArray(value.sidebarMenus)
    );
}

/**
 * 현재 사용자 조회 API 응답 데이터 검사
 *
 * API 응답의 success 값과 실제 사용자 정보의
 * 기본 구조를 함께 검사합니다.
 *
 * @param value 현재 사용자 조회 API 응답
 * @returns 정상적인 사용자 정보 또는 null
 */
function parseCurrentUserResponse(
    value: unknown
): CurrentUser | null {

    if (
        typeof value !== "object" ||
        value === null ||
        Array.isArray(value)
    ) {
        return null;
    }

    if (
        !("success" in value) ||
        value.success !== true ||
        !("data" in value) ||
        !isCurrentUser(value.data)
    ) {
        return null;
    }

    return value.data;
}

/**
 * 사용자 정보 조회 작업 취소 및 자원 정리
 *
 * - 예약된 후속 조회 취소
 * - 사용자 정보 조회 제한 시간 타이머 정리
 * - 진행 중인 HTTP 요청 취소
 * - 요청 취소 객체 참조 정리
 *
 * @param task 정리할 사용자 정보 조회 작업
 */
function disposeUserRefreshTask(
    task: UserRefreshTask
): void {

    task.pending = false;

    if (task.timeoutTimer !== null) {

        clearTimeout(task.timeoutTimer);

        task.timeoutTimer = null;
    }

    task.controller?.abort();

    task.controller = null;
}

/**
 * 비밀번호 변경 후속 인증 확인 작업 정리
 *
 * @param task 정리할 후속 인증 확인 작업
 */
function disposePasswordChangeAuthCheckTask(
    task: PasswordChangeAuthCheckTask
): void {

    if (task.timeoutTimer !== null) {

        clearTimeout(task.timeoutTimer);

        task.timeoutTimer = null;
    }

    task.controller.abort();
}

/**
 * 로그인 사용자 정보 및 접근 권한을
 * 하위 컴포넌트에 공유하는 Provider
 *
 * - 로그인 사용자 정보 조회
 * - 유효 권한 및 메뉴 정보 관리
 * - 사용자 정보 조회 중복 방지
 * - 추가 갱신 요청 처리
 * - 사용자 정보 조회 제한 시간 관리
 * - React Strict Mode 대응
 * - 이전 조회 작업의 응답 반영 방지
 * - 실시간 권한 변경 이벤트 처리
 * - 실시간 인증 무효화 이벤트 처리
 * - SSE 재연결 이후 최신 권한 조회
 * - SSE 재연결 인증 실패 상태 처리
 * - 주기적인 인증 및 권한 상태 재확인
 * - 비밀번호 변경 모달 상태 관리
 * - 비밀번호 변경 요청 중복 방지
 * - 인증 무효화 및 로그인 화면 이동 분리
 * - 비밀번호 변경 후속 인증 상태 확인
 * - 비밀번호 변경 완료 모달 관리
 * - 모달 표시 중 기존 업무 화면 조작 차단
 * - 인증 무효화 이후 기존 업무 화면 제거
 */
export function AuthProvider({
                                 children,
                             }: {
    children: ReactNode;
}) {

    const router = useRouter();

    /**
     * 공통 실시간 이벤트 기능
     *
     * connectionVersion은 SSE 연결이
     * 성공할 때마다 증가합니다.
     *
     * 연결 상태뿐만 아니라 연결 성공 횟수를
     * 함께 확인하여 재연결 이후 사용자 정보
     * 갱신 요청이 누락되지 않도록 합니다.
     *
     * authenticationFailureVersion은
     * SSE 재연결 과정에서 HTTP 401 응답을
     * 확인할 때마다 증가합니다.
     *
     * 해당 값의 변경을 감지하여
     * 현재 사용자 인증 상태를 다시 확인합니다.
     */
    const {
        subscribe,
        connectionStatus,
        connectionVersion,
        authenticationFailureVersion,
        resumeConnection,
    } = useEvent();

    /**
     * 현재 로그인 사용자 정보
     */
    const [user, setUser] =
        useState<CurrentUser | null>(null);

    /**
     * 사용자 정보 조회 중 여부
     */
    const [loading, setLoading] =
        useState<boolean>(true);

    /**
     * 기존 인증 무효화 상태
     *
     * 인증 실패 또는 비밀번호 변경 성공 이후
     * 기존 사용자 정보 및 업무 화면을 제거하기 위해
     * 사용합니다.
     *
     * 로그인 화면 이동 여부와는 별도로 관리합니다.
     */
    const [
        authenticationInvalidated,
        setAuthenticationInvalidated,
    ] = useState<boolean>(false);

    /**
     * 기존 인증 무효화 상태 참조
     *
     * React 렌더링 완료 여부와 관계없이
     * 기존 인증 무효화 여부를 즉시 확인합니다.
     *
     * 인증 무효화 이후 늦게 도착한 사용자 정보
     * 조회 응답이 기존 인증 상태를 복구하지
     * 못하도록 방지합니다.
     */
    const authenticationInvalidatedRef =
        useRef<boolean>(false);

    /**
     * 로그인 화면 이동 중 여부
     *
     * 인증 실패 이후 불필요한 사용자 정보 조회 및
     * 중복 로그인 화면 이동을 방지합니다.
     */
    const redirecting = useRef(false);

    /**
     * Provider 활성 상태
     */
    const mounted = useRef(false);

    /**
     * Provider Effect 실행 세대
     *
     * React Strict Mode 또는 Effect 재실행으로
     * 이전 조회 작업과 새로운 조회 작업이
     * 서로 영향을 주지 않도록 구분합니다.
     *
     * Effect가 시작되거나 종료될 때마다
     * 실행 세대를 변경합니다.
     */
    const generationRef = useRef(0);

    /**
     * 현재 사용자 정보 조회 작업
     *
     * 동시에 여러 갱신 요청이 발생하더라도
     * 현재 진행 중인 조회 작업을 재사용합니다.
     */
    const refreshTaskRef =
        useRef<UserRefreshTask | null>(null);

    /**
     * 마지막으로 처리한 SSE 연결 성공 횟수
     *
     * 동일한 SSE 연결 성공 상태에 대해
     * 사용자 정보 갱신이 반복되지 않도록 합니다.
     */
    const lastConnectionVersionRef = useRef(0);

    /**
     * 마지막으로 처리한 SSE 재연결 인증 실패 횟수
     *
     * 동일한 인증 실패 상태에 대해
     * 사용자 정보 갱신이 반복되지 않도록 합니다.
     *
     * DB의 인증 버전(auth_version)과는
     * 관계없는 클라이언트 내부 상태입니다.
     */
    const lastAuthenticationFailureVersionRef =
        useRef(0);

    /**
     * 비밀번호 변경 진행 상태
     *
     * 모달 표시 및 요청 진행 상태를
     * 하나의 상태 값으로 관리합니다.
     */
    const [
        passwordChangeStatus,
        setPasswordChangeStatus,
    ] = useState<PasswordChangeStatus>("CLOSED");

    /**
     * 비밀번호 변경 진행 상태 참조
     *
     * 모달 열기, 닫기, 요청 시작 및 결과 처리 과정에서
     * React 렌더링 완료 여부와 관계없이
     * 현재 상태를 동기적으로 확인합니다.
     */
    const passwordChangeStatusRef =
        useRef<PasswordChangeStatus>("CLOSED");

    /**
     * 비밀번호 변경 요청 대상 사용자 ID
     *
     * 비밀번호 변경 모달을 열었던 사용자와
     * 후속 인증 확인 과정에서 조회한 사용자가
     * 동일한지 확인하기 위해 사용합니다.
     *
     * 비밀번호 및 인증 토큰은 저장하지 않습니다.
     */
    const passwordChangeUserIdRef =
        useRef<number | null>(null);

    /**
     * 비밀번호 변경 완료 메시지
     *
     * 비밀번호 변경 API에서 반환한 성공 메시지를
     * 완료 모달에 전달하기 위해 사용합니다.
     */
    const [
        passwordChangeMessage,
        setPasswordChangeMessage,
    ] = useState<string>("");

    /**
     * 비밀번호 변경 후속 인증 확인 작업
     *
     * 비밀번호 변경 결과 처리 중
     * 독립적인 최신 인증 상태 확인 요청을
     * 관리하기 위해 사용합니다.
     */
    const passwordChangeAuthCheckTaskRef =
        useRef<PasswordChangeAuthCheckTask | null>(
            null
        );

    /**
     * 비밀번호 변경 후속 안내 메시지
     *
     * 비밀번호 변경 결과 확인 불가 또는
     * 후속 인증 확인 실패 등으로 재로그인이
     * 필요한 경우 사용합니다.
     *
     * 성공 완료 메시지와 구분하여 관리합니다.
     */
    const [
        passwordChangeNotice,
        setPasswordChangeNotice,
    ] = useState<string>("");

    /**
     * 로그인 화면 이동 보류 여부
     *
     * 비밀번호 변경 요청이 진행 중이거나
     * 변경 완료 안내를 표시하는 동안에는
     * 일반 인증 실패 처리에 의한 로그인 화면
     * 이동을 보류합니다.
     *
     * 비밀번호 변경 결과 확인 불가 안내를
     * 표시하는 동안에도 로그인 화면 이동을
     * 사용자 확인 시점까지 보류합니다.
     *
     * 인증 무효화 자체를 보류하지는 않습니다.
     */
    const isLoginRedirectDeferred =
        passwordChangeStatus === "SUBMITTING" ||
        passwordChangeStatus === "COMPLETED" ||
        passwordChangeNotice.length > 0;

    /**
     * 비밀번호 변경 모달 표시 여부
     */
    const isPasswordChangeModalOpen =
        passwordChangeStatus === "EDITING" ||
        passwordChangeStatus === "SUBMITTING";

    /**
     * 기존 업무 화면 조작 차단 여부
     *
     * 비밀번호 변경 모달 또는 완료 모달이
     * 표시되는 동안 기존 업무 화면에 대한
     * 사용자 입력 및 포커스 이동을 차단합니다.
     */
    const isBackgroundInteractionDisabled =
        passwordChangeStatus !== "CLOSED" ||
        passwordChangeNotice.length > 0;

    /**
     * 비밀번호 변경 진행 상태 변경
     *
     * Ref와 React 상태를 함께 변경하여
     * 동기적 상태 검사와 화면 렌더링 상태가
     * 일관되게 유지되도록 합니다.
     *
     * @param status 변경할 비밀번호 변경 진행 상태
     */
    const updatePasswordChangeStatus = useCallback(
        (status: PasswordChangeStatus): void => {

            passwordChangeStatusRef.current = status;

            setPasswordChangeStatus(status);
        },
        []
    );

    /**
     * 현재 사용자 정보 조회 작업 무효화
     *
     * 현재 조회 작업 참조를 먼저 제거한 후
     * 진행 중인 HTTP 요청 및 타이머를 정리합니다.
     *
     * 이전 조회 작업이 뒤늦게 종료되더라도
     * 현재 인증 상태를 변경할 수 없습니다.
     */
    const cancelUserRefresh = useCallback(
        (): void => {

            const task = refreshTaskRef.current;

            refreshTaskRef.current = null;

            if (task) {

                disposeUserRefreshTask(task);
            }
        },
        []
    );

    /**
     * 비밀번호 변경 후속 인증 확인 작업 취소
     *
     * 현재 작업 참조를 먼저 제거하여
     * 이전 인증 확인 결과가 반영되지 않도록 합니다.
     */
    const cancelPasswordChangeAuthCheck = useCallback(
        (): void => {

            const task =
                passwordChangeAuthCheckTaskRef.current;

            passwordChangeAuthCheckTaskRef.current =
                null;

            if (task) {

                disposePasswordChangeAuthCheckTask(
                    task
                );
            }
        },
        []
    );

    /**
     * 기존 사용자 인증 상태 무효화
     *
     * - 동기적 인증 무효화 상태 설정
     * - 기존 사용자 정보 조회 작업 취소
     * - 비밀번호 변경 후속 인증 확인 작업 취소
     * - 현재 사용자 정보 제거
     * - 초기 로딩 상태 종료
     * - 기존 업무 화면 제거
     *
     * 로그인 화면 이동은 별도 함수에서 처리합니다.
     *
     * 이 함수는 클라이언트의 인증 상태를 제거하며
     * 서버 JWT 또는 DB 인증 버전을 직접 변경하지 않습니다.
     */
    const invalidateAuthentication = useCallback(
        (): void => {

            /**
             * 종료된 Provider에서는
             * 인증 상태를 변경하지 않습니다.
             */
            if (!mounted.current) {
                return;
            }

            /**
             * 인증 무효화 상태 먼저 설정
             *
             * 이후 사용자 정보 조회 응답이
             * 기존 인증 상태를 복구하지 못하도록 합니다.
             */
            authenticationInvalidatedRef.current =
                true;

            /**
             * 진행 중인 사용자 정보 조회 작업 정리
             */
            cancelUserRefresh();

            /**
             * 비밀번호 변경 후속 인증 확인 작업 정리
             */
            cancelPasswordChangeAuthCheck();

            /**
             * 기존 인증 상태 및 사용자 정보 제거
             */
            setAuthenticationInvalidated(true);

            setUser(null);

            setLoading(false);
        },
        [
            cancelUserRefresh,
            cancelPasswordChangeAuthCheck,
        ]
    );

    /**
     * 로그인 화면 이동
     *
     * 인증 무효화 및 로그인 화면 이동을
     * 별도의 처리 과정으로 구분합니다.
     *
     * 중복 이동을 방지하고 로그인 화면으로 이동하기 전에
     * 비밀번호 변경 관련 상태를 정리합니다.
     */
    const redirectToLogin = useCallback(
        (): void => {

            /**
             * 종료된 Provider 또는 이미 로그인 화면
             * 이동 중인 경우 중복 처리를 방지합니다.
             */
            if (
                !mounted.current ||
                redirecting.current
            ) {
                return;
            }

            /**
             * 기존 사용자 인증 상태 무효화
             */
            invalidateAuthentication();

            /**
             * 로그인 화면 이동 상태 설정
             */
            redirecting.current = true;

            try {

                /**
                 * 로그인 화면 이동
                 *
                 * replace를 사용하여 현재 업무 화면이
                 * 브라우저 방문 기록에 추가되지 않도록 합니다.
                 */
                router.replace("/login");

                router.refresh();

            } catch {

                /**
                 * 동기적 화면 이동 오류 발생 시
                 * 로그인 화면 이동 상태를 복구합니다.
                 *
                 * 기존 사용자 인증 상태는
                 * 복구하지 않습니다.
                 */
                redirecting.current = false;

                /**
                 * Next.js 라우터를 이용한 이동 중
                 * 동기적 오류가 발생한 경우
                 * 브라우저 페이지 이동을 사용합니다.
                 */
                window.location.replace("/login");
            }

            /**
             * 비밀번호 변경 관련 상태 정리
             */
            passwordChangeUserIdRef.current = null;

            setPasswordChangeMessage("");

            setPasswordChangeNotice("");

            updatePasswordChangeStatus("CLOSED");
        },
        [
            router,
            invalidateAuthentication,
            updatePasswordChangeStatus,
        ]
    );

    /**
     * 공통 인증 실패 처리
     *
     * 사용자 정보 조회 과정에서 HTTP 401 응답을
     * 확인한 경우 호출합니다.
     *
     * 비밀번호 변경 요청이 진행 중인 경우에는
     * 기존 인증 및 업무 화면을 즉시 제거하되
     * 비밀번호 변경 API 결과를 확인할 때까지
     * 로그인 화면 이동을 보류합니다.
     *
     * 일반적인 인증 실패 상황에서는
     * 기존과 동일하게 로그인 화면으로 이동합니다.
     */
    const handleAuthenticationFailure = useCallback(
        (): void => {

            if (
                !mounted.current ||
                redirecting.current
            ) {
                return;
            }

            /**
             * 기존 인증 상태 즉시 무효화
             */
            invalidateAuthentication();

            /**
             * 현재 비밀번호 변경 진행 상태 확인
             */
            const status =
                passwordChangeStatusRef.current;

            /**
             * 비밀번호 변경 요청 또는 완료 안내 중에는
             * 로그인 화면 이동만 보류합니다.
             *
             * 기존 업무 화면 및 사용자 정보는
             * 이미 제거된 상태입니다.
             */
            if (
                status === "SUBMITTING" ||
                status === "COMPLETED"
            ) {
                return;
            }

            /**
             * 일반적인 인증 실패 처리
             */
            redirectToLogin();
        },
        [
            invalidateAuthentication,
            redirectToLogin,
        ]
    );

    /**
     * 현재 로그인 사용자 정보 조회
     *
     * - 기존 GET /api/auth/current-user API 재사용
     * - 중복 조회 요청 방지
     * - 진행 중인 조회 Promise 재사용
     * - 조회 중 추가 요청 발생 시 후속 조회
     * - 사용자 정보 조회 제한 시간 적용
     * - 이전 Effect의 조회 결과 반영 방지
     * - 인증 무효화 이후 이전 응답 반영 방지
     * - 비밀번호 변경 진행 상태에 따른 인증 실패 처리
     */
    const refreshUser = useCallback(
        (): Promise<void> => {

            /**
             * Provider 종료, 기존 인증 무효화 또는
             * 로그인 화면 이동 중인 경우
             * 새로운 사용자 정보 조회를 수행하지 않습니다.
             */
            if (
                !mounted.current ||
                redirecting.current ||
                authenticationInvalidatedRef.current
            ) {
                return Promise.resolve();
            }

            /**
             * 비밀번호 변경 후속 인증 확인이 진행 중인 경우
             * 일반 사용자 정보 조회를 수행하지 않습니다.
             *
             * 후속 인증 확인 작업에서 최신 사용자 정보를
             * 독립적으로 조회하고 반영합니다.
             */
            if (
                passwordChangeAuthCheckTaskRef.current
                !== null
            ) {
                return Promise.resolve();
            }

            /**
             * 현재 Provider Effect 실행 세대 조회
             */
            const generation = generationRef.current;

            /**
             * 진행 중인 사용자 정보 조회 작업 확인
             */
            const existingTask =
                refreshTaskRef.current;

            /**
             * 동일한 Effect에서 사용자 정보 조회가
             * 진행 중인 경우 기존 Promise를 재사용합니다.
             *
             * 추가 갱신 요청을 기록하여
             * 현재 조회 완료 이후 다시 조회합니다.
             *
             * 여러 요청이 동시에 발생하더라도
             * 각각 별도의 HTTP 요청을 생성하지 않습니다.
             */
            if (
                existingTask &&
                existingTask.generation === generation
            ) {

                existingTask.pending = true;

                return existingTask.promise;
            }

            /**
             * 새로운 사용자 정보 조회 작업 생성
             *
             * 실제 조회 Promise는 아래에서 설정합니다.
             */
            const task: UserRefreshTask = {
                generation,
                promise: Promise.resolve(),
                pending: false,
                controller: null,
                timeoutTimer: null,
            };

            /**
             * 현재 사용자 정보 조회 작업 등록
             */
            refreshTaskRef.current = task;

            /**
             * 현재 조회 작업의 유효성 확인
             *
             * 다음 조건을 모두 만족하는 경우에만
             * 조회 결과를 현재 Provider에 반영합니다.
             *
             * - Provider가 활성 상태
             * - 로그인 화면 이동 중이 아님
             * - 기존 인증이 무효화되지 않음
             * - 동일한 Effect 실행 세대
             * - 현재 등록된 조회 작업과 동일
             */
            function isCurrentTask(): boolean {

                return (
                    mounted.current &&
                    !redirecting.current &&
                    !authenticationInvalidatedRef.current &&
                    generationRef.current ===
                    task.generation &&
                    refreshTaskRef.current === task
                );
            }

            /**
             * 사용자 정보 조회 작업 실행
             *
             * Promise.resolve().then()을 사용하여
             * 조회 작업 정보를 먼저 등록한 이후
             * 실제 비동기 조회를 시작합니다.
             */
            task.promise = Promise.resolve()
                .then(async () => {

                    /**
                     * 조회 작업이 시작되기 전에
                     * Provider가 종료되었는지 확인합니다.
                     */
                    if (!isCurrentTask()) {
                        return;
                    }

                    do {

                        /**
                         * 추가 갱신 요청 상태 초기화
                         *
                         * 현재 조회가 시작된 이후
                         * 새로운 갱신 요청이 발생하면
                         * pending 상태가 다시 true로 변경됩니다.
                         */
                        task.pending = false;

                        /**
                         * 현재 HTTP 요청 취소 객체 생성
                         */
                        const abortController =
                            new AbortController();

                        task.controller =
                            abortController;

                        /**
                         * 사용자 정보 조회 제한 시간 초과 여부
                         *
                         * Provider 종료로 인한 요청 취소와
                         * 요청 제한 시간 초과를 구분합니다.
                         */
                        let timedOut = false;

                        /**
                         * 사용자 정보 조회 제한 시간 설정
                         *
                         * 서버가 응답하지 않는 경우
                         * 진행 중인 fetch 요청을 취소하여
                         * 후속 사용자 정보 조회가
                         * 무기한 대기하지 않도록 합니다.
                         */
                        task.timeoutTimer = setTimeout(() => {

                            timedOut = true;

                            abortController.abort();

                        }, USER_REQUEST_TIMEOUT);

                        try {

                            /**
                             * 현재 로그인 사용자 정보 조회
                             *
                             * Redis에 저장된 권한 정보가 아닌
                             * MySQL 기준 최신 사용자 정보 및
                             * 유효 권한 정보를 조회합니다.
                             *
                             * 서버에서 JWT의 인증 버전과
                             * DB의 인증 버전도 함께 확인합니다.
                             */
                            const response = await fetch(
                                "/api/auth/current-user",
                                {
                                    method: "GET",
                                    credentials: "same-origin",
                                    cache: "no-store",
                                    redirect: "error",
                                    signal: abortController.signal,
                                }
                            );

                            /**
                             * 이전 조회 작업 또는
                             * 취소된 요청의 응답 반영 방지
                             */
                            if (
                                !isCurrentTask() ||
                                abortController.signal.aborted
                            ) {
                                continue;
                            }

                            /**
                             * 로그인 인증 실패
                             *
                             * - 인증 쿠키 없음
                             * - JWT 만료
                             * - 유효하지 않은 JWT
                             * - 사용자 계정 비활성화
                             * - JWT와 DB의 인증 버전 불일치
                             *
                             * 공통 인증 실패 처리 함수를 통해
                             * 기존 사용자 인증 상태를 무효화합니다.
                             *
                             * 비밀번호 변경 진행 상태에 따라
                             * 로그인 화면 이동 여부를 결정합니다.
                             */
                            if (response.status === 401) {

                                handleAuthenticationFailure();

                                return;
                            }

                            /**
                             * 기타 서버 오류 처리
                             *
                             * 일시적인 서버 장애 또는
                             * DB 연결 오류로 인해
                             * 사용자를 강제로 로그아웃시키지 않습니다.
                             *
                             * 기존 사용자 정보는 유지하며
                             * 다음 갱신 요청에서 다시 조회합니다.
                             */
                            if (!response.ok) {

                                console.error(
                                    "사용자 정보 조회 실패:",
                                    response.status
                                );

                                continue;
                            }

                            /**
                             * 사용자 정보 응답 데이터 변환
                             */
                            const result: unknown =
                                await response.json();

                            /**
                             * 응답 데이터 변환 이후에도
                             * 현재 조회 작업인지 다시 확인합니다.
                             *
                             * 이전 Effect에서 시작된 요청이
                             * 새로운 사용자 정보를 덮어쓰는 것을
                             * 방지합니다.
                             */
                            if (
                                !isCurrentTask() ||
                                abortController.signal.aborted
                            ) {
                                continue;
                            }

                            /**
                             * 현재 사용자 정보 응답 구조 검사
                             */
                            const currentUser =
                                parseCurrentUserResponse(
                                    result
                                );

                            /**
                             * 사용자 정보 조회 성공
                             *
                             * 최신 사용자 기본 정보,
                             * 유효 권한 및 사이드바 메뉴 정보를
                             * 현재 인증 Context에 반영합니다.
                             */
                            if (currentUser !== null) {

                                /**
                                 * 비밀번호 변경 모달이 열린 이후
                                 * 다른 사용자로 인증 상태가 변경된 경우
                                 * 기존 비밀번호 변경 작업을 중단합니다.
                                 *
                                 * 다른 사용자의 인증 정보로
                                 * 기존 비밀번호 변경 작업을
                                 * 계속 진행하지 않도록 합니다.
                                 */
                                if (
                                    passwordChangeUserIdRef.current
                                    !== null &&
                                    passwordChangeUserIdRef.current
                                    !== currentUser.userId
                                ) {

                                    handleAuthenticationFailure();

                                    return;
                                }

                                setUser(currentUser);

                                /**
                                 * 인증 정상화 이후 SSE 연결 복구 요청
                                 *
                                 * SSE 재연결 과정에서 HTTP 401 응답이
                                 * 발생하여 재연결이 중단된 경우에도
                                 * 현재 사용자 인증이 정상으로 확인되면
                                 * SSE 연결을 복구합니다.
                                 *
                                 * 실제 SSE 재연결 및 중복 연결 방지는
                                 * EventProvider에서 담당합니다.
                                 */
                                resumeConnection();

                            } else {

                                /**
                                 * 예상하지 못한 응답 데이터
                                 *
                                 * 정상적인 인증 실패 응답이 아니므로
                                 * 기존 사용자 정보를 유지합니다.
                                 */
                                console.error(
                                    "유효하지 않은 사용자 정보 조회 응답"
                                );
                            }

                        } catch (error) {

                            /**
                             * 현재 조회 작업이 종료되었거나
                             * 이전 Effect의 요청인 경우
                             * 별도의 오류 처리를 수행하지 않습니다.
                             */
                            if (!isCurrentTask()) {
                                continue;
                            }

                            /**
                             * 사용자 정보 조회 제한 시간 초과
                             *
                             * 인증 만료로 판단하지 않으며
                             * 기존 사용자 정보를 유지합니다.
                             */
                            if (timedOut) {

                                console.warn(
                                    "[AuthProvider] 사용자 정보 조회 대기 시간 초과"
                                );

                            } else if (
                                !abortController.signal.aborted
                            ) {

                                /**
                                 * 일반적인 사용자 정보 조회 오류
                                 *
                                 * Provider 종료 등으로 발생한
                                 * 정상적인 요청 취소는
                                 * 오류 로그에서 제외합니다.
                                 */
                                console.error(
                                    "사용자 정보 조회 오류:",
                                    error
                                );
                            }

                        } finally {

                            /**
                             * 사용자 정보 조회 제한 시간 타이머 정리
                             */
                            if (task.timeoutTimer !== null) {

                                clearTimeout(
                                    task.timeoutTimer
                                );

                                task.timeoutTimer = null;
                            }

                            /**
                             * 현재 요청 취소 객체 정리
                             */
                            if (
                                task.controller ===
                                abortController
                            ) {

                                task.controller = null;
                            }
                        }

                        /**
                         * 현재 조회 중 추가 갱신 요청이
                         * 발생한 경우 최신 사용자 정보를
                         * 다시 조회합니다.
                         *
                         * 여러 추가 요청은 pending 상태를
                         * 통해 하나의 후속 조회로 통합합니다.
                         */

                    } while (
                        task.pending &&
                        isCurrentTask()
                        );

                })
                .finally(() => {

                    /**
                     * 현재 등록된 조회 작업인지 확인
                     *
                     * 이전 Effect의 조회 작업이
                     * 뒤늦게 종료되더라도
                     * 새로운 Effect의 조회 작업 정보를
                     * 제거하지 않도록 합니다.
                     */
                    if (
                        refreshTaskRef.current !== task
                    ) {
                        return;
                    }

                    /**
                     * 현재 사용자 정보 조회 작업 정리
                     */
                    refreshTaskRef.current = null;

                    /**
                     * 동일한 Provider Effect에서
                     * 조회가 완료된 경우에만
                     * 초기 로딩 상태를 종료합니다.
                     */
                    if (
                        mounted.current &&
                        generationRef.current ===
                        task.generation
                    ) {

                        setLoading(false);
                    }
                });

            /**
             * 현재 사용자 정보 조회 Promise 반환
             *
             * 호출자는 현재 조회 및 예약된 후속 조회가
             * 종료될 때까지 기다릴 수 있습니다.
             */
            return task.promise;
        },
        [
            handleAuthenticationFailure,
            resumeConnection,
        ]
    );

    /**
     * 비밀번호 변경 모달 열기
     *
     * 다음 조건을 모두 만족하는 경우에만
     * 비밀번호 변경 모달을 표시합니다.
     *
     * - Provider 활성 상태
     * - 로그인 사용자 정보 존재
     * - 초기 사용자 정보 조회 완료
     * - 기존 인증이 유효한 상태
     * - 로그인 화면 이동 중이 아님
     * - 비밀번호 변경 모달이 닫힌 상태
     */
    function openPasswordChangeModal(): void {

        if (
            !mounted.current ||
            !user ||
            loading ||
            redirecting.current ||
            authenticationInvalidatedRef.current ||
            passwordChangeStatusRef.current !== "CLOSED"
        ) {
            return;
        }

        /**
         * 비밀번호 변경 요청 대상 사용자 저장
         */
        passwordChangeUserIdRef.current =
            user.userId;

        /**
         * 이전 비밀번호 변경 안내 메시지 초기화
         */
        setPasswordChangeMessage("");

        setPasswordChangeNotice("");

        /**
         * 비밀번호 변경 입력 상태 전환
         */
        updatePasswordChangeStatus("EDITING");
    }

    /**
     * 비밀번호 변경 모달 닫기
     *
     * 비밀번호 입력 상태에서만 모달 종료를 허용합니다.
     *
     * API 요청 진행 중이거나 비밀번호 변경이
     * 완료된 경우에는 일반적인 모달 종료를
     * 허용하지 않습니다.
     */
    function closePasswordChangeModal(): void {

        if (
            !mounted.current ||
            redirecting.current ||
            authenticationInvalidatedRef.current ||
            passwordChangeStatusRef.current !== "EDITING"
        ) {
            return;
        }

        /**
         * 비밀번호 변경 관련 상태 정리
         */
        passwordChangeUserIdRef.current = null;

        setPasswordChangeMessage("");

        setPasswordChangeNotice("");

        /**
         * 비밀번호 변경 모달 종료
         */
        updatePasswordChangeStatus("CLOSED");
    }

    /**
     * 비밀번호 변경 요청 시작
     *
     * 비밀번호 변경 모달에서 실제 API 요청을
     * 수행하기 전에 호출합니다.
     *
     * 상위 AuthProvider에서도 현재 인증 상태 및
     * 비밀번호 변경 진행 상태를 동기적으로 확인하여
     * 중복 요청을 방지합니다.
     *
     * @returns 비밀번호 변경 요청 시작 허용 여부
     */
    function handlePasswordChangeSubmitStart(): boolean {

        /**
         * 비밀번호 변경 요청 시작 조건 검사
         */
        if (
            !mounted.current ||
            !user ||
            loading ||
            redirecting.current ||
            authenticationInvalidatedRef.current ||
            passwordChangeStatusRef.current !== "EDITING" ||
            passwordChangeUserIdRef.current !== user.userId
        ) {
            return false;
        }

        /**
         * 비밀번호 변경 요청 진행 상태 설정
         *
         * Ref를 먼저 변경하여 React 렌더링 완료 전에
         * 다른 요청이 발생하더라도 중복 실행을 방지합니다.
         */
        updatePasswordChangeStatus("SUBMITTING");

        /**
         * 비밀번호 변경 요청 시작 허용
         */
        return true;
    }

    /**
     * 비밀번호 변경 후속 인증 상태 확인
     *
     * 일반 사용자 정보 조회와 달리
     * 실제 인증 확인 결과를 반환합니다.
     *
     * 일반 refreshUser()는 일시적인 서버 오류 발생 시
     * 기존 사용자 정보를 유지하므로 비밀번호 변경
     * 후속 인증 확인에 그대로 사용할 수 없습니다.
     *
     * - 기존 사용자 정보 조회 작업 취소
     * - 독립적인 최신 사용자 정보 조회
     * - 사용자 정보 조회 제한 시간 적용
     * - 실제 HTTP 인증 실패 여부 확인
     * - 기존 사용자와 동일한 사용자 여부 확인
     * - 응답 데이터 기본 구조 검사
     * - 이전 인증 확인 작업의 응답 반영 방지
     *
     * @returns 현재 사용자 인증 확인 결과
     */
    const checkPasswordChangeAuthentication =
        useCallback(
            async (): Promise<UserAuthenticationResult> => {

                /**
                 * 현재 Provider 및 비밀번호 변경 상태 검사
                 */
                if (
                    !mounted.current ||
                    redirecting.current ||
                    passwordChangeStatusRef.current
                    !== "SUBMITTING"
                ) {
                    return "CANCELLED";
                }

                /**
                 * 기존 인증이 이미 무효화된 경우
                 * 인증 상태를 다시 복구하지 않습니다.
                 */
                if (
                    authenticationInvalidatedRef.current
                ) {
                    return "UNAUTHORIZED";
                }

                /**
                 * 비밀번호 변경 요청 대상 사용자 ID 확인
                 */
                const expectedUserId =
                    passwordChangeUserIdRef.current;

                if (expectedUserId === null) {
                    return "UNKNOWN";
                }

                /**
                 * 이전 사용자 정보 조회 작업 취소
                 *
                 * 비밀번호 변경 요청 이전에 시작된
                 * 사용자 정보 조회 결과를 재사용하지 않습니다.
                 */
                cancelUserRefresh();

                /**
                 * 이전 후속 인증 확인 작업 정리
                 */
                cancelPasswordChangeAuthCheck();

                /**
                 * 새로운 후속 인증 확인 작업 생성
                 */
                const task: PasswordChangeAuthCheckTask = {
                    generation: generationRef.current,
                    controller: new AbortController(),
                    timeoutTimer: null,
                };

                /**
                 * 현재 후속 인증 확인 작업 등록
                 */
                passwordChangeAuthCheckTaskRef.current =
                    task;

                /**
                 * 현재 후속 인증 확인 작업의 유효성 검사
                 */
                function isCurrentAuthCheckTask(): boolean {

                    return (
                        mounted.current &&
                        !redirecting.current &&
                        !authenticationInvalidatedRef.current &&
                        generationRef.current ===
                        task.generation &&
                        passwordChangeStatusRef.current ===
                        "SUBMITTING" &&
                        passwordChangeAuthCheckTaskRef.current
                        === task
                    );
                }

                try {

                    /**
                     * 후속 인증 확인 요청 제한 시간 설정
                     */
                    task.timeoutTimer = setTimeout(() => {

                        task.controller.abort();

                    }, USER_REQUEST_TIMEOUT);

                    /**
                     * 현재 사용자 인증 상태 조회
                     *
                     * 비밀번호 변경 API 응답 이후
                     * 새로운 HTTP 요청을 수행합니다.
                     */
                    const response = await fetch(
                        "/api/auth/current-user",
                        {
                            method: "GET",
                            credentials: "same-origin",
                            cache: "no-store",
                            redirect: "error",
                            signal: task.controller.signal,
                        }
                    );

                    /**
                     * 현재 후속 인증 확인 작업 여부 검사
                     */
                    if (!isCurrentAuthCheckTask()) {
                        return "CANCELLED";
                    }

                    /**
                     * 요청 제한 시간 초과 여부 검사
                     */
                    if (task.controller.signal.aborted) {
                        return "UNKNOWN";
                    }

                    /**
                     * 서버에서 확인한 사용자 인증 실패
                     */
                    if (response.status === 401) {
                        return "UNAUTHORIZED";
                    }

                    /**
                     * 기타 서버 오류
                     *
                     * 현재 인증 상태를 확인할 수 없는
                     * 상태로 처리합니다.
                     */
                    if (!response.ok) {
                        return "UNKNOWN";
                    }

                    /**
                     * 현재 사용자 정보 응답 데이터 변환
                     */
                    const result: unknown =
                        await response.json();

                    /**
                     * 응답 데이터 변환 이후에도
                     * 현재 인증 확인 작업인지 검사합니다.
                     */
                    if (!isCurrentAuthCheckTask()) {
                        return "CANCELLED";
                    }

                    if (task.controller.signal.aborted) {
                        return "UNKNOWN";
                    }

                    /**
                     * 현재 사용자 정보 응답 구조 검사
                     */
                    const currentUser =
                        parseCurrentUserResponse(result);

                    if (currentUser === null) {
                        return "UNKNOWN";
                    }

                    /**
                     * 비밀번호 변경 요청 대상 사용자와
                     * 현재 인증된 사용자 일치 여부 확인
                     */
                    if (
                        currentUser.userId !==
                        expectedUserId
                    ) {
                        return "UNAUTHORIZED";
                    }

                    /**
                     * 최신 사용자 정보 반영
                     *
                     * 비밀번호 변경이 성공한 경우에는
                     * 해당 함수의 결과를 사용하여
                     * 기존 인증 상태를 복구하지 않습니다.
                     *
                     * 입력값 오류, 요청 오류 또는
                     * 변경 충돌 이후 인증 상태가
                     * 정상적으로 확인된 경우에만 사용합니다.
                     */
                    setUser(currentUser);

                    setLoading(false);

                    /**
                     * 인증 정상화 이후 SSE 연결 복구 요청
                     */
                    resumeConnection();

                    /**
                     * 현재 사용자 인증 확인 성공
                     */
                    return "AUTHENTICATED";

                } catch {

                    /**
                     * 이전 인증 확인 작업 또는
                     * Provider 종료로 인한 요청 취소
                     */
                    if (!isCurrentAuthCheckTask()) {
                        return "CANCELLED";
                    }

                    /**
                     * 네트워크 오류, 응답 데이터 오류 또는
                     * 요청 제한 시간 초과로 인해
                     * 인증 상태를 확인할 수 없는 경우
                     */
                    return "UNKNOWN";

                } finally {

                    /**
                     * 후속 인증 확인 요청 타이머 정리
                     */
                    if (task.timeoutTimer !== null) {

                        clearTimeout(task.timeoutTimer);

                        task.timeoutTimer = null;
                    }

                    /**
                     * 현재 후속 인증 확인 작업 참조 정리
                     *
                     * 이전 작업의 finally가 새로운 작업의
                     * 참조를 제거하지 않도록 합니다.
                     */
                    if (
                        passwordChangeAuthCheckTaskRef.current
                        === task
                    ) {

                        passwordChangeAuthCheckTaskRef.current =
                            null;
                    }
                }
            },
            [
                cancelUserRefresh,
                cancelPasswordChangeAuthCheck,
                resumeConnection,
            ]
        );

    /**
     * 비밀번호 변경 후 재로그인 안내
     *
     * 비밀번호 변경 결과를 확인할 수 없거나
     * 후속 인증 상태를 확인할 수 없는 경우 사용합니다.
     *
     * 기존 사용자 정보 및 업무 화면을 제거하고
     * 사용자에게 재로그인이 필요하다는 사실을 안내합니다.
     *
     * 비밀번호 변경 성공으로 표시하지 않습니다.
     *
     * @param message 재로그인 안내 메시지
     */
    function requirePasswordChangeRelogin(
        message: string
    ): void {

        if (!mounted.current) {
            return;
        }

        /**
         * 기존 사용자 인증 상태 무효화
         */
        invalidateAuthentication();

        /**
         * 비밀번호 변경 성공 메시지 초기화
         */
        setPasswordChangeMessage("");

        /**
         * 비밀번호 변경 입력 모달 종료
         */
        passwordChangeUserIdRef.current = null;

        /**
         * 재로그인 안내 메시지 설정
         */
        setPasswordChangeNotice(message);

        updatePasswordChangeStatus("CLOSED");
    }

    /**
     * 비밀번호 변경 요청 결과 처리
     *
     * 비밀번호 변경 모달에서 API 응답을 처리한 후
     * 결과 유형과 메시지를 전달받습니다.
     *
     * SUCCESS:
     * 기존 인증 상태를 무효화하고 완료 모달을 표시합니다.
     *
     * VALIDATION_ERROR:
     * 현재 사용자 인증을 다시 확인한 후
     * 인증이 유효한 경우 입력 상태로 복귀합니다.
     *
     * REQUEST_ERROR:
     * 현재 사용자 인증을 다시 확인한 후
     * 인증이 유효한 경우 입력 상태로 복귀합니다.
     *
     * UNAUTHORIZED:
     * 기존 인증 상태를 무효화하고
     * 로그인 화면으로 이동합니다.
     *
     * CONFLICT:
     * 최신 인증 상태를 확인하고
     * 인증이 유효한 경우에만 입력 상태로 복귀합니다.
     *
     * UNKNOWN_RESULT:
     * 비밀번호 변경 결과를 확인할 수 없으므로
     * 기존 인증 상태를 제거하고 재로그인을 안내합니다.
     *
     * @param result 비밀번호 변경 요청 처리 결과
     */
    async function handlePasswordChangeSubmitResult(
        result: PasswordChangeResult
    ): Promise<void> {

        /**
         * 현재 Provider 및 비밀번호 변경 상태 검사
         *
         * 이미 종료된 비밀번호 변경 작업의
         * 결과를 반영하지 않습니다.
         */
        if (
            !mounted.current ||
            redirecting.current ||
            passwordChangeStatusRef.current
            !== "SUBMITTING"
        ) {
            return;
        }

        /**
         * 현재 Provider Effect 실행 세대 저장
         *
         * 비동기 후속 처리 이후에도 동일한
         * Provider 실행 세대인지 확인합니다.
         */
        const generation = generationRef.current;

        /**
         * 현재 비밀번호 변경 결과 처리 작업인지 검사
         */
        function isCurrentResultHandling(): boolean {

            return (
                mounted.current &&
                !redirecting.current &&
                generationRef.current === generation &&
                passwordChangeStatusRef.current ===
                "SUBMITTING"
            );
        }

        try {

            switch (result.type) {

                /**
                 * 비밀번호 변경 성공
                 *
                 * SSE 인증 무효화 이벤트의 수신 여부와
                 * 관계없이 기존 인증 상태를 제거합니다.
                 *
                 * 비밀번호 변경 완료 안내가 표시되는 동안
                 * 기존 업무 화면은 제거된 상태로 유지합니다.
                 */
                case "SUCCESS": {

                    invalidateAuthentication();

                    passwordChangeUserIdRef.current =
                        null;

                    setPasswordChangeNotice("");

                    setPasswordChangeMessage(
                        result.message
                    );

                    updatePasswordChangeStatus(
                        "COMPLETED"
                    );

                    return;
                }

                /**
                 * 사용자 인증 실패
                 */
                case "UNAUTHORIZED": {

                    invalidateAuthentication();

                    redirectToLogin();

                    return;
                }

                /**
                 * 비밀번호 변경 결과 확인 불가
                 *
                 * 서버에서 비밀번호 변경이 이미 완료되었거나
                 * 이후 완료될 가능성이 존재합니다.
                 *
                 * 현재 사용자 조회 API가 정상 응답하더라도
                 * 비밀번호 변경 실패를 확정할 수 없습니다.
                 *
                 * 기존 인증 상태를 복구하지 않고
                 * 재로그인을 안내합니다.
                 */
                case "UNKNOWN_RESULT": {

                    requirePasswordChangeRelogin(
                        PASSWORD_CHANGE_UNKNOWN_RESULT_MESSAGE
                    );

                    return;
                }

                /**
                 * 입력값 검증 오류
                 * 요청 형식 오류
                 * 비밀번호 변경 요청 충돌
                 */
                case "VALIDATION_ERROR":
                case "REQUEST_ERROR":
                case "CONFLICT": {

                    /**
                     * 비밀번호 변경 API 응답 이전에
                     * 기존 인증이 이미 무효화된 경우
                     * 입력 상태로 복귀하지 않습니다.
                     */
                    if (
                        authenticationInvalidatedRef.current
                    ) {

                        redirectToLogin();

                        return;
                    }

                    /**
                     * 비밀번호 변경 요청 이후
                     * 최신 사용자 인증 상태 확인
                     */
                    const authenticationResult =
                        await checkPasswordChangeAuthentication();

                    /**
                     * 이전 Provider 또는 종료된
                     * 비밀번호 변경 작업의 결과 반영 방지
                     */
                    if (!isCurrentResultHandling()) {
                        return;
                    }

                    /**
                     * 후속 인증 확인 과정에서
                     * 기존 인증이 무효화된 경우
                     */
                    if (
                        authenticationInvalidatedRef.current
                    ) {

                        redirectToLogin();

                        return;
                    }

                    /**
                     * 현재 사용자 인증 상태 확인 결과 처리
                     */
                    switch (authenticationResult) {

                        /**
                         * 현재 사용자 인증 정상
                         *
                         * 기존 입력 모달을 유지하고
                         * 사용자가 입력값을 수정할 수 있도록
                         * 요청 진행 상태를 해제합니다.
                         */
                        case "AUTHENTICATED":

                            updatePasswordChangeStatus(
                                "EDITING"
                            );

                            /**
                             * 후속 인증 확인 과정에서 발생한
                             * 일반 사용자 정보 갱신 요청을
                             * 보완하기 위해 최신 정보를
                             * 다시 조회합니다.
                             */
                            void refreshUser();

                            return;

                        /**
                         * 현재 사용자 인증 실패
                         */
                        case "UNAUTHORIZED":

                            invalidateAuthentication();

                            redirectToLogin();

                            return;

                        /**
                         * 인증 상태 확인 불가
                         *
                         * 기존 인증 상태를 신뢰하지 않고
                         * 재로그인을 안내합니다.
                         */
                        case "UNKNOWN":
                        case "CANCELLED":

                            requirePasswordChangeRelogin(
                                PASSWORD_CHANGE_AUTH_CHECK_FAILED_MESSAGE
                            );

                            return;
                    }
                }
            }

        } catch {

            /**
             * 비밀번호 변경 후속 처리 중
             * 예상하지 못한 예외 발생
             *
             * 인증 상태를 확정할 수 없는 경우
             * 기존 업무 화면으로 복귀하지 않습니다.
             *
             * 비밀번호 변경 API 요청을 자동으로
             * 다시 수행하지 않습니다.
             */
            if (!isCurrentResultHandling()) {
                return;
            }

            requirePasswordChangeRelogin(
                PASSWORD_CHANGE_AUTH_CHECK_FAILED_MESSAGE
            );
        }
    }

    /**
     * 비밀번호 변경 완료 확인
     *
     * 완료 모달의 확인 버튼을 클릭하면 호출합니다.
     *
     * 기존 인증은 이미 무효화된 상태이므로
     * 비밀번호 변경 API를 다시 호출하지 않고
     * 로그인 화면으로 이동합니다.
     */
    function handlePasswordChangeConfirm(): void {

        if (
            !mounted.current ||
            redirecting.current ||
            passwordChangeStatusRef.current
            !== "COMPLETED"
        ) {
            return;
        }

        redirectToLogin();
    }

    /**
     * 비밀번호 변경 후 재로그인 안내 확인
     *
     * 재로그인 안내 모달에서 로그아웃 API를 호출하여
     * 기존 인증 쿠키 제거가 확인된 이후 실행합니다.
     *
     * 클라이언트 인증 상태는 이미 무효화되어 있으므로
     * 브라우저 페이지 이동을 통해 서버 인증 상태를
     * 새롭게 확인하도록 처리합니다.
     */
    function handlePasswordChangeNoticeConfirm(): void {

        if (
            !mounted.current ||
            redirecting.current ||
            !authenticationInvalidatedRef.current
        ) {
            throw new Error("LOGIN_REDIRECT_UNAVAILABLE");
        }

        /**
         * 로그인 화면 이동 중복 방지
         */
        redirecting.current = true;

        try {

            /**
             * 브라우저 페이지 전체 이동
             *
             * 기존 업무 화면의 React 상태를 유지하지 않고
             * 로그인 페이지를 새롭게 요청합니다.
             */
            window.location.replace("/login");

        } catch (error) {

            /**
             * 화면 이동 실패 시 재시도 허용
             *
             * 기존 사용자 인증 상태는 복구하지 않습니다.
             */
            redirecting.current = false;

            throw error;
        }
    }

    /**
     * Provider 최초 실행 시 사용자 정보 조회
     *
     * - 최초 인증 상태 확인
     * - Effect 실행 세대 관리
     * - 60초마다 인증 및 권한 상태 재확인
     * - 브라우저 창 활성화 시 인증 상태 재확인
     * - Provider 종료 시 진행 중인 조회 취소
     * - 비밀번호 변경 후속 인증 확인 작업 정리
     */
    useEffect(() => {

        /**
         * 새로운 Provider Effect 실행 세대 시작
         *
         * React Strict Mode 또는 Effect 재실행 시
         * 이전 조회 작업과 새로운 조회 작업을
         * 구분할 수 있도록 합니다.
         */
        generationRef.current += 1;

        /**
         * Provider 활성 상태 설정
         */
        mounted.current = true;

        /**
         * 이전 Effect의 SSE 연결 처리 상태 초기화
         */
        lastConnectionVersionRef.current = 0;

        /**
         * 이전 Effect의 SSE 인증 실패 처리 상태 초기화
         */
        lastAuthenticationFailureVersionRef.current = 0;

        /**
         * 최초 로그인 사용자 정보 조회
         */
        void refreshUser();

        /**
         * 주기적인 인증 및 권한 상태 재확인
         *
         * Redis Pub/Sub 또는 SSE 연결 장애로 인해
         * 권한 변경 및 인증 무효화 이벤트가
         * 누락된 경우에도 최신 사용자 정보를
         * 다시 조회합니다.
         *
         * SSE 연결 상태와 관계없이 실행합니다.
         */
        const intervalId = window.setInterval(() => {

            void refreshUser();

        }, USER_REFRESH_INTERVAL);

        /**
         * 브라우저 창 활성화 시 인증 상태 재확인
         *
         * 다른 창에서 작업하거나
         * 장시간 브라우저를 사용하지 않은 이후
         * 다시 ERP 화면으로 돌아왔을 때
         * 최신 사용자 정보를 조회합니다.
         */
        const handleFocus = () => {

            void refreshUser();
        };

        window.addEventListener(
            "focus",
            handleFocus
        );

        /**
         * Provider 종료 시 자원 정리
         *
         * 이전 Effect의 조회 작업이
         * 새로운 Effect에 영향을 주지 않도록
         * 실행 세대와 현재 조회 작업을 먼저 정리합니다.
         */
        return () => {

            /**
             * Provider 비활성 상태 설정
             */
            mounted.current = false;

            /**
             * 기존 Effect 실행 세대 무효화
             */
            generationRef.current += 1;

            /**
             * 현재 사용자 정보 조회 작업 정리
             */
            cancelUserRefresh();

            /**
             * 비밀번호 변경 후속 인증 확인 작업 정리
             */
            cancelPasswordChangeAuthCheck();

            /**
             * 인증 확인 타이머 제거
             */
            window.clearInterval(intervalId);

            /**
             * 브라우저 이벤트 리스너 제거
             */
            window.removeEventListener(
                "focus",
                handleFocus
            );
        };

    }, [
        refreshUser,
        cancelUserRefresh,
        cancelPasswordChangeAuthCheck,
    ]);

    /**
     * 실시간 권한 변경 이벤트 구독
     *
     * 권한 변경 이벤트 수신 시
     * 최신 사용자 및 권한 정보를 조회합니다.
     *
     * Redis 구독 연결 복구 이후 전달되는
     * 권한 변경 이벤트도 동일하게 처리합니다.
     *
     * 실제 권한 정보는 SSE 메시지에서 가져오지 않고
     * 현재 사용자 조회 API를 통해 확인합니다.
     */
    useEffect(() => {

        const unsubscribe = subscribe(
            ERP_EVENT_TYPES.PERMISSION_CHANGED,
            () => {

                void refreshUser();
            }
        );

        /**
         * Provider 종료 시 이벤트 구독 해제
         */
        return unsubscribe;

    }, [
        subscribe,
        refreshUser,
    ]);

    /**
     * 실시간 인증 무효화 이벤트 구독
     *
     * 비밀번호 변경, 비밀번호 초기화 및
     * 계정 비활성화 등으로 기존 인증이
     * 무효화된 경우 전달되는 이벤트입니다.
     *
     * 이벤트 수신만으로 사용자를 로그아웃시키지 않고
     * 현재 사용자 조회 API를 호출하여
     * 실제 인증 상태를 다시 확인합니다.
     *
     * 다른 브라우저 탭에서 이미 재로그인하여
     * 새로운 인증 쿠키가 발급된 경우에는
     * 기존 인증 무효화 이벤트가 전달되더라도
     * 현재 인증이 유효하면 로그인 상태를 유지합니다.
     *
     * 비밀번호 변경 후속 인증 확인이 진행 중인 경우
     * 현재 확인 작업을 취소하고 새로운 사용자 정보
     * 조회를 요청합니다.
     */
    useEffect(() => {

        /**
         * 인증 무효화 이벤트 리스너 등록
         *
         * 이벤트에 포함된 인증 버전을
         * 클라이언트에서 직접 비교하지 않습니다.
         *
         * 현재 인증 쿠키와 DB 인증 버전의
         * 일치 여부는 서버에서 확인합니다.
         */
        const unsubscribe = subscribe(
            ERP_EVENT_TYPES.AUTH_INVALIDATED,
            () => {

                /**
                 * 인증 무효화 이벤트 수신 이전에
                 * 시작된 후속 인증 확인 작업을
                 * 신뢰하지 않습니다.
                 */
                cancelPasswordChangeAuthCheck();

                /**
                 * 기존 사용자 정보 조회 작업도
                 * 취소하여 이벤트 수신 이후의
                 * 최신 인증 상태를 확인합니다.
                 */
                cancelUserRefresh();

                void refreshUser();
            }
        );

        /**
         * Provider 종료 시 이벤트 구독 해제
         */
        return unsubscribe;

    }, [
        subscribe,
        refreshUser,
        cancelUserRefresh,
        cancelPasswordChangeAuthCheck,
    ]);

    /**
     * SSE 연결 성공 및 재연결 처리
     *
     * 최초 SSE 연결 또는 재연결 성공 시
     * 최신 사용자 정보를 조회합니다.
     *
     * connectionStatus뿐만 아니라
     * connectionVersion을 함께 사용하여
     * 연결 성공 여부를 구분합니다.
     *
     * SSE 연결 단절 중 유실된 권한 변경 및
     * 인증 무효화 이벤트를 최신 사용자 정보
     * 조회를 통해 보완합니다.
     */
    useEffect(() => {

        /**
         * SSE 연결이 완료되지 않은 경우
         */
        if (connectionStatus !== "CONNECTED") {
            return;
        }

        /**
         * 유효한 SSE 연결 성공 횟수 확인
         */
        if (connectionVersion <= 0) {
            return;
        }

        /**
         * 이미 처리한 SSE 연결 성공 상태인지 확인
         *
         * 동일한 연결에 대한 사용자 정보 조회가
         * 반복되지 않도록 합니다.
         */
        if (
            lastConnectionVersionRef.current ===
            connectionVersion
        ) {
            return;
        }

        /**
         * 현재 SSE 연결 성공 횟수 저장
         */
        lastConnectionVersionRef.current =
            connectionVersion;

        /**
         * SSE 연결 성공 이후 최신 사용자 정보 조회
         */
        void refreshUser();

    }, [
        connectionStatus,
        connectionVersion,
        refreshUser,
    ]);

    /**
     * SSE 재연결 인증 실패 상태 처리
     *
     * EventProvider에서 SSE 재연결을 시도하기 전에
     * 현재 사용자 인증 상태를 확인합니다.
     *
     * 해당 과정에서 HTTP 401 응답이 발생하면
     * authenticationFailureVersion이 증가합니다.
     *
     * 인증 무효화 이벤트를 직접 수신하지 못한 경우에도
     * 인증 실패 상태 변경을 통해 현재 사용자 정보를
     * 즉시 다시 조회할 수 있도록 합니다.
     *
     * 실제 로그인 화면 이동은 refreshUser()의
     * 공통 인증 실패 처리 정책을 재사용합니다.
     */
    useEffect(() => {

        /**
         * 인증 실패가 발생하지 않은 초기 상태
         */
        if (authenticationFailureVersion <= 0) {
            return;
        }

        /**
         * 이미 처리한 인증 실패 상태인지 확인
         *
         * 동일한 인증 실패 상태에 대해
         * 사용자 정보 조회가 반복되지 않도록 합니다.
         */
        if (
            lastAuthenticationFailureVersionRef.current ===
            authenticationFailureVersion
        ) {
            return;
        }

        /**
         * 현재 인증 실패 발생 횟수 저장
         */
        lastAuthenticationFailureVersionRef.current =
            authenticationFailureVersion;

        /**
         * 이전 인증 확인 작업 취소
         *
         * SSE 재연결 과정에서 인증 실패가 확인되었으므로
         * 이전에 시작된 인증 확인 결과를 재사용하지 않습니다.
         */
        cancelPasswordChangeAuthCheck();

        cancelUserRefresh();

        /**
         * 현재 사용자 인증 상태 재확인
         *
         * 인증 상태가 유효하지 않은 경우
         * refreshUser()에서 사용자 정보를 제거합니다.
         *
         * 비밀번호 변경 요청이 진행 중인 경우에는
         * 로그인 화면 이동만 보류합니다.
         */
        void refreshUser();

    }, [
        authenticationFailureVersion,
        refreshUser,
        cancelUserRefresh,
        cancelPasswordChangeAuthCheck,
    ]);

    /**
     * 로그인 사용자의 역할 보유 여부 확인
     *
     * @param roleCode 확인할 역할 코드
     * @returns 역할 보유 여부
     */
    function hasRole(
        roleCode: string
    ): boolean {

        return user?.roles.includes(roleCode) ?? false;
    }

    /**
     * 로그인 사용자의 메뉴 접근 권한 확인
     *
     * @param menuCode 확인할 메뉴 코드
     * @returns 메뉴 접근 가능 여부
     */
    function hasMenu(
        menuCode: string
    ): boolean {

        return user?.menus.includes(menuCode) ?? false;
    }

    /**
     * 로그인 사용자의 상세 기능 권한 확인
     *
     * @param permissionCode 확인할 상세 기능 권한 코드
     * @returns 상세 기능 실행 가능 여부
     */
    function hasPermission(
        permissionCode: string
    ): boolean {

        return (
            user?.permissions.includes(permissionCode)
            ?? false
        );
    }

    /**
     * 로그인 사용자의 복수 상세 기능 권한 확인
     *
     * - 요청한 모든 권한을 보유해야 허용
     *
     * @param permissionCodes 확인할 상세 기능 권한 코드 목록
     * @returns 모든 상세 기능 권한 보유 여부
     */
    function hasPermissions(
        permissionCodes: string[]
    ): boolean {

        /**
         * 사용자 정보 또는 검사 대상이 없는 경우
         * 접근을 허용하지 않습니다.
         */
        if (
            !user ||
            permissionCodes.length === 0
        ) {
            return false;
        }

        return permissionCodes.every(
            (permissionCode) =>
                user.permissions.includes(
                    permissionCode
                )
        );
    }

    /**
     * 하위 컴포넌트에 인증 정보 및 권한 검사 함수 제공
     *
     * 비밀번호 변경 모달은 기존 업무 화면 및
     * PagePermissionGuard 외부에 배치합니다.
     *
     * 기존 인증이 무효화되어 업무 화면이 제거되더라도
     * 진행 중인 비밀번호 변경 모달과 완료 모달은
     * 필요한 시점까지 유지할 수 있습니다.
     */
    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                hasRole,
                hasMenu,
                hasPermission,
                hasPermissions,
                refreshUser,
                openPasswordChangeModal,
                passwordChangeStatus,
                isLoginRedirectDeferred,
            }}
        >

            {/* 기존 ERP 업무 화면 */}
            {!authenticationInvalidated && (

                <div
                    inert={
                        isBackgroundInteractionDisabled
                    }
                    className="contents"
                >
                    {children}
                </div>
            )}

            {/* 비밀번호 변경 입력 모달 */}
            <ChangePasswordModal
                isOpen={isPasswordChangeModalOpen}
                submitting={
                    passwordChangeStatus === "SUBMITTING"
                }
                authenticationInvalidated={
                    authenticationInvalidated
                }
                onClose={closePasswordChangeModal}
                onSubmitStart={
                    handlePasswordChangeSubmitStart
                }
                onSubmitResult={
                    handlePasswordChangeSubmitResult
                }
            />

            {/* 비밀번호 변경 완료 모달 */}
            {passwordChangeStatus === "COMPLETED" && (

                <PasswordChangeCompleteModal
                    message={passwordChangeMessage}
                    onConfirm={
                        handlePasswordChangeConfirm
                    }
                />
            )}

            {/* 비밀번호 변경 후 재로그인 안내 */}
            {passwordChangeNotice && (

                <PasswordChangeReloginNotice
                    message={passwordChangeNotice}
                    onConfirm={
                        handlePasswordChangeNoticeConfirm
                    }
                />
            )}

        </AuthContext.Provider>
    );
}

/**
 * 비밀번호 변경 후 재로그인 안내 Props
 */
interface PasswordChangeReloginNoticeProps {
    message: string;

    onConfirm: () => void;
}

/**
 * 재로그인 안내 로그아웃 요청 제한 시간
 *
 * 단위: 밀리초
 */
const PASSWORD_CHANGE_LOGOUT_TIMEOUT = 10_000;

/**
 * 비밀번호 변경 후 재로그인 안내
 *
 * 비밀번호 변경 결과 확인 불가 또는
 * 후속 인증 확인 실패 시 표시합니다.
 *
 * 비밀번호 변경 성공 모달과 구분하여
 * 변경이 성공한 것으로 잘못 안내하지 않습니다.
 *
 * - 기존 업무 화면 복귀 차단
 * - 로그아웃 API를 통한 인증 쿠키 제거
 * - 로그아웃 요청 중복 실행 방지
 * - 로그아웃 요청 제한 시간 관리
 * - 로그아웃 실패 시 재시도 허용
 * - 로그아웃 성공 후 로그인 화면 이동
 */
function PasswordChangeReloginNotice({
                                         message,
                                         onConfirm,
                                     }: PasswordChangeReloginNoticeProps) {

    /**
     * 재로그인 안내 모달 참조
     *
     * 로그아웃 요청 중 확인 버튼이 비활성화되는 경우
     * 모달 내부에 키보드 포커스를 유지합니다.
     */
    const modalRef =
        useRef<HTMLDivElement>(null);

    /**
     * 확인 버튼 참조
     */
    const confirmButtonRef =
        useRef<HTMLButtonElement>(null);

    /**
     * 로그아웃 요청 진행 상태
     */
    const [submitting, setSubmitting] =
        useState(false);

    /**
     * 로그아웃 및 로그인 화면 이동 오류 메시지
     */
    const [errorMessage, setErrorMessage] =
        useState("");

    /**
     * 현재 로그아웃 요청 참조
     *
     * React 상태가 화면에 반영되기 이전에도
     * 중복 요청을 차단할 수 있도록 관리합니다.
     */
    const logoutControllerRef =
        useRef<AbortController | null>(null);

    /**
     * 로그아웃 요청 제한 시간 타이머
     */
    const logoutTimeoutRef =
        useRef<ReturnType<typeof setTimeout> | null>(
            null
        );

    /**
     * 컴포넌트 종료 시 진행 중인 요청 정리
     *
     * 기존 요청 참조를 먼저 제거하여
     * 종료된 컴포넌트에서 비동기 응답을
     * 처리하지 않도록 합니다.
     */
    useEffect(() => {

        return () => {

            const controller =
                logoutControllerRef.current;

            logoutControllerRef.current = null;

            // 로그아웃 요청 제한 시간 타이머 정리
            if (logoutTimeoutRef.current !== null) {

                clearTimeout(
                    logoutTimeoutRef.current
                );

                logoutTimeoutRef.current = null;
            }

            // 진행 중인 로그아웃 요청 중단
            controller?.abort();
        };

    }, []);

    /**
     * 모달 내부 키보드 포커스 관리
     *
     * - 요청 대기 상태: 확인 버튼
     * - 요청 진행 상태: 모달 자체
     * - 요청 실패 상태: 다시 시도 버튼
     */
    useEffect(() => {

        const focusFrame = requestAnimationFrame(() => {

            if (submitting) {

                modalRef.current?.focus();

                return;
            }

            confirmButtonRef.current?.focus();
        });

        return () => {

            cancelAnimationFrame(focusFrame);
        };

    }, [submitting]);

    /**
     * 재로그인 안내 확인 처리
     *
     * 기존 인증 쿠키를 제거한 이후
     * 로그인 화면으로 이동합니다.
     *
     * 로그아웃 요청이 실패한 경우에는
     * 기존 안내 모달을 유지하며 재시도를 허용합니다.
     *
     * 비밀번호 변경 API는 다시 호출하지 않습니다.
     */
    async function handleConfirm(): Promise<void> {

        /**
         * 로그아웃 요청 중복 실행 방지
         */
        if (logoutControllerRef.current !== null) {
            return;
        }

        /**
         * 새로운 로그아웃 요청 생성
         */
        const controller =
            new AbortController();

        logoutControllerRef.current = controller;

        setSubmitting(true);

        setErrorMessage("");

        /**
         * 로그인 화면 이동 요청 여부
         *
         * 이동 요청이 정상적으로 시작된 경우
         * 페이지가 종료될 때까지 중복 요청을 차단합니다.
         */
        let navigationStarted = false;

        /**
         * 로그아웃 요청 제한 시간 설정
         *
         * 응답 본문 처리까지 포함하여
         * 최대 10초 동안 요청을 기다립니다.
         */
        logoutTimeoutRef.current = setTimeout(() => {

            controller.abort();

        }, PASSWORD_CHANGE_LOGOUT_TIMEOUT);

        try {

            /**
             * 기존 로그아웃 API 호출
             *
             * HttpOnly 인증 쿠키는 클라이언트에서
             * 직접 제거할 수 없으므로 서버 API를 통해
             * 쿠키를 만료시킵니다.
             */
            const response = await fetch(
                "/api/auth/logout",
                {
                    method: "POST",
                    credentials: "same-origin",
                    cache: "no-store",
                    redirect: "error",
                    signal: controller.signal,
                }
            );

            /**
             * 로그아웃 API HTTP 응답 확인
             */
            if (!response.ok) {

                throw new Error(
                    "LOGOUT_REQUEST_FAILED"
                );
            }

            /**
             * 로그아웃 응답 데이터 조회
             */
            const result: unknown =
                await response.json();

            /**
             * 종료된 요청의 응답 처리 방지
             */
            if (
                logoutControllerRef.current !== controller
            ) {
                return;
            }

            /**
             * 요청 제한 시간 초과 여부 확인
             */
            if (controller.signal.aborted) {

                throw new Error(
                    "LOGOUT_REQUEST_ABORTED"
                );
            }

            /**
             * 로그아웃 응답 데이터 검증
             *
             * HTTP 성공 응답만으로 로그아웃 성공을
             * 확정하지 않고 실제 success 값도 확인합니다.
             */
            if (
                typeof result !== "object" ||
                result === null ||
                Array.isArray(result) ||
                !("success" in result) ||
                result.success !== true
            ) {

                throw new Error(
                    "INVALID_LOGOUT_RESPONSE"
                );
            }

            /**
             * 로그아웃 요청 성공
             *
             * 서버의 인증 쿠키 만료 응답을 확인한 이후
             * AuthProvider의 로그인 화면 이동 함수를 호출합니다.
             */
            onConfirm();

            navigationStarted = true;

        } catch {

            /**
             * 이미 종료된 요청의 오류 처리 방지
             */
            if (
                logoutControllerRef.current !== controller
            ) {
                return;
            }

            /**
             * 로그아웃 또는 화면 이동 실패 안내
             *
             * 기존 인증 상태를 복구하지 않으며
             * 다시 시도 버튼을 통해 재시도를 허용합니다.
             */
            if (controller.signal.aborted) {

                setErrorMessage(
                    "로그아웃 요청 시간이 초과되었습니다. 다시 시도해 주세요."
                );

            } else {

                setErrorMessage(
                    "재로그인 처리 중 오류가 발생했습니다. 다시 시도해 주세요."
                );
            }

        } finally {

            /**
             * 현재 요청에 대해서만 상태 정리
             */
            if (
                logoutControllerRef.current === controller
            ) {

                /**
                 * 로그아웃 요청 제한 시간 타이머 정리
                 */
                if (logoutTimeoutRef.current !== null) {

                    clearTimeout(
                        logoutTimeoutRef.current
                    );

                    logoutTimeoutRef.current = null;
                }

                /**
                 * 로그아웃 또는 화면 이동 실패 시
                 * 요청 상태를 초기화하여 재시도를 허용합니다.
                 *
                 * 정상적으로 화면 이동을 시작한 경우에는
                 * 컴포넌트 종료 시까지 요청 상태를 유지합니다.
                 */
                if (!navigationStarted) {

                    logoutControllerRef.current = null;

                    setSubmitting(false);
                }
            }
        }
    }

    return (
        <div className="modal-overlay">

            <div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-label="재로그인 안내"
                aria-busy={submitting}
                tabIndex={-1}
                className="modal-container max-w-md"
                onKeyDown={(event) => {

                    /**
                     * ESC 키를 통한 안내 종료 방지
                     */
                    if (event.key === "Escape") {

                        event.preventDefault();

                        event.stopPropagation();

                        return;
                    }

                    /**
                     * 모달 내부 키보드 포커스 유지
                     *
                     * 로그아웃 요청 중에는 모달 자체에,
                     * 요청 대기 중에는 확인 버튼에
                     * 포커스를 유지합니다.
                     */
                    if (event.key === "Tab") {

                        event.preventDefault();

                        if (submitting) {

                            modalRef.current?.focus();

                        } else {

                            confirmButtonRef.current?.focus();
                        }
                    }
                }}
            >

                {/* 재로그인 안내 영역 */}
                <div className="flex flex-col items-center text-center">

                    {/* 재로그인 안내 아이콘 */}
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-amber-100">

                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.8}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-9 w-9 text-amber-600"
                            aria-hidden="true"
                        >
                            <circle
                                cx="12"
                                cy="12"
                                r="9"
                            />

                            <path d="M12 8v5" />

                            <path d="M12 16h.01" />
                        </svg>

                    </div>

                    {/* 안내 제목 */}
                    <h2 className="mt-5 text-xl font-semibold text-slate-900">
                        재로그인 안내
                    </h2>

                    {/* 안내 메시지 */}
                    <div className="mt-4 w-full rounded-lg bg-slate-50 p-4">

                        <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600">
                            {message}
                        </p>

                    </div>

                    {/* 로그아웃 및 화면 이동 실패 안내 */}
                    {errorMessage && (

                        <div
                            role="alert"
                            className="mt-4 w-full rounded-lg bg-red-50 p-3"
                        >

                            <p className="text-sm leading-relaxed text-red-600">
                                {errorMessage}
                            </p>

                        </div>
                    )}

                </div>

                {/* 하단 확인 버튼 영역 */}
                <div className="mt-6 border-t border-slate-200 pt-4">

                    <button
                        ref={confirmButtonRef}
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                            void handleConfirm();
                        }}
                        className="btn-primary w-full"
                    >
                        {submitting
                            ? "처리 중..."
                            : errorMessage
                                ? "다시 시도"
                                : "확인"}
                    </button>

                </div>

            </div>

        </div>
    );
}

/**
 * 공통 인증 정보 사용 Hook
 *
 * AuthProvider 하위 컴포넌트에서만 사용 가능합니다.
 */
export function useAuth(): AuthContextType {

    const context = useContext(AuthContext);

    if (!context) {

        throw new Error(
            "useAuth는 AuthProvider 내부에서 사용해야 합니다."
        );
    }

    return context;
}
