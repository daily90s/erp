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
import type { SidebarMenu } from "@/features/permissions/types";
import { useEvent } from "@/components/providers/EventProvider";
import { ERP_EVENT_TYPES } from "@/lib/event-types";

/**
 * 사용자 정보 조회 설정
 *
 * - 사용자 정보 조회 제한 시간: 10초
 * - 사용자 인증 및 권한 재확인 주기: 60초
 *
 * 실시간 권한 변경 이벤트가 누락되더라도
 * 주기적인 사용자 정보 조회를 통해
 * 최신 인증 상태 및 권한 정보를 반영합니다.
 */
const USER_REQUEST_TIMEOUT = 10000;
const USER_REFRESH_INTERVAL = 60000;

/**
 * 현재 로그인 사용자 정보
 * GET /api/auth/current-user 응답 데이터
 */
export interface CurrentUser {
    userId: number;
    loginId: string;
    employeeId: number;
    employeeName: string;

    // 사용자의 유효 권한 코드 목록
    roles: string[];

    // 접근 가능한 메뉴 코드 목록
    menus: string[];

    // 실행 가능한 상세 기능 권한 코드 목록
    permissions: string[];

    // 사이드바 구성용 메뉴 계층 정보
    sidebarMenus: SidebarMenu[];
}

/**
 * 공통 인증 Context 데이터 타입
 */
interface AuthContextType {
    user: CurrentUser | null;
    loading: boolean;
    hasRole: (roleCode: string) => boolean;
    hasMenu: (menuCode: string) => boolean;
    hasPermission: (permissionCode: string) => boolean;
    hasPermissions: (permissionCodes: string[]) => boolean;
    refreshUser: () => Promise<void>;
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
 * 공통 인증 Context
 */
const AuthContext =
    createContext<AuthContextType | null>(null);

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
 * - SSE 재연결 이후 최신 권한 조회
 * - 주기적인 인증 및 권한 상태 재확인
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
     */
    const {
        subscribe,
        connectionStatus,
        connectionVersion,
    } = useEvent();

    // 현재 로그인 사용자 정보
    const [user, setUser] =
        useState<CurrentUser | null>(null);

    // 사용자 정보 조회 중 여부
    const [loading, setLoading] = useState(true);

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
     * 기존 boolean 기반 중복 요청 관리 대신
     * 실제 진행 중인 Promise와 요청 정보를
     * 하나의 객체로 관리합니다.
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
     * 현재 로그인 사용자 정보 조회
     *
     * - 기존 GET /api/auth/current-user API 재사용
     * - 중복 조회 요청 방지
     * - 진행 중인 조회 Promise 재사용
     * - 조회 중 추가 요청 발생 시 후속 조회
     * - 사용자 정보 조회 제한 시간 적용
     * - 이전 Effect의 조회 결과 반영 방지
     * - 인증 실패 시 로그인 화면으로 이동
     */
    const refreshUser = useCallback(
        (): Promise<void> => {

            /**
             * Provider 종료 또는 로그인 화면 이동 중인 경우
             * 새로운 사용자 정보 조회를 수행하지 않습니다.
             */
            if (
                !mounted.current ||
                redirecting.current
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
             * - 동일한 Effect 실행 세대
             * - 현재 등록된 조회 작업과 동일
             */
            function isCurrentTask(): boolean {
                return (
                    mounted.current &&
                    !redirecting.current &&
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
                             */
                            const response = await fetch(
                                "/api/auth/current-user",
                                {
                                    method: "GET",
                                    credentials: "same-origin",
                                    cache: "no-store",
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
                             * - 사용자 계정 비활성화
                             *
                             * 인증 실패가 확인된 경우에만
                             * 사용자 정보를 제거하고
                             * 로그인 화면으로 이동합니다.
                             */
                            if (response.status === 401) {
                                redirecting.current = true;

                                task.pending = false;

                                setUser(null);

                                router.replace("/login");
                                router.refresh();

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
                            const result =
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
                             * 사용자 정보 조회 성공
                             *
                             * 최신 사용자 기본 정보,
                             * 유효 권한 및 사이드바 메뉴 정보를
                             * 현재 인증 Context에 반영합니다.
                             */
                            if (
                                result?.success === true &&
                                result.data
                            ) {
                                setUser(result.data);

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
        [router]
    );

    /**
     * Provider 최초 실행 시 사용자 정보 조회
     *
     * - 최초 인증 상태 확인
     * - Effect 실행 세대 관리
     * - 60초마다 인증 및 권한 상태 재확인
     * - 브라우저 창 활성화 시 인증 상태 재확인
     * - Provider 종료 시 진행 중인 조회 취소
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
         * 최초 로그인 사용자 정보 조회
         */
        void refreshUser();

        /**
         * 주기적인 인증 및 권한 상태 재확인
         *
         * Redis Pub/Sub 또는 SSE 연결 장애로 인해
         * 권한 변경 이벤트가 누락된 경우에도
         * 최신 사용자 정보를 다시 조회합니다.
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
             * 현재 진행 중인 사용자 정보 조회 작업 확인
             */
            const task = refreshTaskRef.current;

            /**
             * 현재 조회 작업 참조 먼저 제거
             *
             * 이전 조회 작업의 finally가
             * 새로운 조회 작업 정보를 제거하는 것을
             * 방지합니다.
             */
            refreshTaskRef.current = null;

            if (task) {
                /**
                 * 예약된 후속 조회 취소
                 */
                task.pending = false;

                /**
                 * 사용자 정보 조회 제한 시간 타이머 정리
                 */
                if (task.timeoutTimer !== null) {
                    clearTimeout(task.timeoutTimer);

                    task.timeoutTimer = null;
                }

                /**
                 * 진행 중인 사용자 정보 조회 요청 취소
                 */
                task.controller?.abort();

                task.controller = null;
            }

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

    }, [refreshUser]);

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

    }, [subscribe, refreshUser]);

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
     * SSE 연결 단절 중 유실된 권한 변경 이벤트를
     * 최신 권한 조회를 통해 보완합니다.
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
     * 로그인 사용자의 역할 보유 여부 확인
     *
     * @param roleCode - 확인할 역할 코드
     * @returns 역할 보유 여부
     */
    function hasRole(roleCode: string): boolean {
        return user?.roles.includes(roleCode) ?? false;
    }

    /**
     * 로그인 사용자의 메뉴 접근 권한 확인
     *
     * @param menuCode - 확인할 메뉴 코드
     * @returns 메뉴 접근 가능 여부
     */
    function hasMenu(menuCode: string): boolean {
        return user?.menus.includes(menuCode) ?? false;
    }

    /**
     * 로그인 사용자의 상세 기능 권한 확인
     *
     * @param permissionCode - 확인할 상세 기능 권한 코드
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
     * @param permissionCodes - 확인할 상세 기능 권한 코드 목록
     * @returns 모든 상세 기능 권한 보유 여부
     */
    function hasPermissions(
        permissionCodes: string[]
    ): boolean {

        // 사용자 정보 또는 검사 대상이 없는 경우 접근 거부
        if (!user || permissionCodes.length === 0) {
            return false;
        }

        return permissionCodes.every(
            (permissionCode) =>
                user.permissions.includes(permissionCode)
        );
    }

    /**
     * 하위 컴포넌트에 인증 정보 및 권한 검사 함수 제공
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
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

/**
 * 공통 인증 정보 사용 Hook
 * AuthProvider 하위 컴포넌트에서만 사용 가능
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