"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from "react";

import {
    getCommonCodesApi,
} from "./api";

import {
    getDefaultCodeLabel,
} from "./constants";

import type {
    CommonCodeGroup,
} from "./types";

/**
 * 공통코드 Context 데이터 구조
 *
 * 업무 화면에서 사용하는 공통코드 목록과
 * 표시 명칭 조회 및 갱신 기능을 제공합니다.
 */
interface CatalogContext {

    // 공통코드 그룹 및 상세코드 목록
    groups: CommonCodeGroup[];

    // 공통코드 조회 오류 메시지
    error: string;

    // 그룹 코드와 상세코드에 해당하는 표시 명칭 조회
    label: (group: string, code: string) => string;

    // 공통코드 목록 갱신
    refresh: () => Promise<void>;
}

/**
 * 공통코드 Context 초기값
 *
 * 서버 조회 전에는 소스에 정의된 기본 표시 명칭을 사용합니다.
 *
 * 기본 표시 명칭은 화면 표시를 위한 대체값이며,
 * 서버의 공통코드 유효성 검증에는 사용하지 않습니다.
 */
const Catalog = createContext<CatalogContext>({
    groups: [],
    error: "",
    label: getDefaultCodeLabel,
    refresh: async () => {},
});

/**
 * 공통코드 전역 상태 관리 Provider
 *
 * - 업무 레이아웃 진입 시 공통코드 일괄 조회
 * - 업무 화면 간 공통코드 데이터 공유
 * - 개별 화면 및 데이터 행별 중복 API 호출 방지
 * - 공통코드 관리 화면에서 저장 후 즉시 갱신
 * - 다른 사용자에 의한 코드 변경 주기적 반영
 *
 * 공통코드 데이터는 클라이언트 화면 표시를 위해 사용하며,
 * 실제 업무 데이터 저장 시에는 서버에서 별도로 검증합니다.
 */
export function CommonCodeProvider({
                                       children,
                                   }: {
    children: ReactNode;
}) {

    // 공통코드 그룹 및 상세코드 목록
    const [groups, setGroups] =
        useState<CommonCodeGroup[]>([]);

    // 공통코드 조회 오류 상태
    const [error, setError] =
        useState("");

    // 이전 조회 요청 취소를 위한 AbortController
    const pending =
        useRef<AbortController | null>(null);

    /**
     * 공통코드 목록 일괄 조회 및 갱신
     *
     * - 이전 조회 요청 취소
     * - 최신 조회 결과만 화면 상태에 반영
     * - 조회 성공 시 기존 오류 초기화
     * - 조회 실패 시 오류 상태 저장
     */
    const refresh = useCallback(() => {

        // 진행 중인 이전 조회 요청 취소
        pending.current?.abort();

        // 신규 조회 요청 제어 객체 생성
        const controller = new AbortController();

        pending.current = controller;

        // 서버 응답 완료 후 공통코드 상태 갱신
        return getCommonCodesApi(controller.signal)
            .then((result) => {

                // 취소된 요청의 응답은 반영하지 않음
                if (controller.signal.aborted) {
                    return;
                }

                setGroups(result);
                setError("");
            })
            .catch((reason) => {

                // 요청 취소로 발생한 오류는 제외
                if (!controller.signal.aborted) {
                    setError(
                        reason instanceof Error
                            ? reason.message
                            : "공통코드를 조회하지 못했습니다."
                    );
                }
            });

    }, []);

    /**
     * 공통코드 초기 조회 및 주기적 갱신
     *
     * - Provider 최초 활성화 시 공통코드 조회
     * - 60초 주기로 공통코드 변경 사항 확인
     * - 브라우저 화면이 표시된 경우에만 주기적 조회
     * - Provider 종료 시 타이머 및 진행 중인 요청 정리
     */
    useEffect(() => {

        // 최초 공통코드 조회
        void refresh();

        // 다른 세션에서 변경한 공통코드 반영
        const timer = window.setInterval(() => {

            // 비활성 브라우저 화면의 불필요한 조회 방지
            if (document.visibilityState === "visible") {
                void refresh();
            }

        }, 60000);

        // Provider 해제 시 자원 정리
        return () => {

            window.clearInterval(timer);

            pending.current?.abort();
        };

    }, [refresh]);

    /**
     * 공통코드 Context 제공 데이터 구성
     *
     * - 그룹 코드와 상세코드를 조합하여 표시 명칭 관리
     * - Map을 사용하여 표시 명칭 검색 효율 향상
     * - 서버 조회 결과에 명칭이 없는 경우 기본 명칭 사용
     * - 공통코드 상태가 변경된 경우에만 재계산
     */
    const value = useMemo<CatalogContext>(() => {

        /**
         * 공통코드 표시 명칭 매핑
         *
         * 예: EMPLOYMENT_STATUS:EMPLOYED → 재직
         */
        const labels = new Map(
            groups.flatMap((group) =>
                group.codes.map((code) => [
                    group.group_code + ":" + code.code,
                    code.code_name,
                ] as const)
            )
        );

        return {
            groups,
            error,
            refresh,

            // DB 조회 명칭을 우선 사용하고 미조회 시 기본 명칭 반환
            label: (group, code) =>
                labels.get(group + ":" + code) ??
                getDefaultCodeLabel(group, code),
        };

    }, [groups, error, refresh]);

    // 하위 업무 화면에 공통코드 Context 제공
    return (
        <Catalog.Provider value={value}>
            {children}
        </Catalog.Provider>
    );
}

/**
 * 공통코드 Context 조회 Hook
 *
 * 업무 화면에서 공통코드 목록, 표시 명칭,
 * 조회 오류 및 갱신 함수를 사용할 수 있도록 제공합니다.
 *
 * 개별 업무 화면에서 공통코드 조회 API를
 * 중복 호출하지 않고 Provider의 데이터를 공유합니다.
 */
export function useCommonCodes() {
    return useContext(Catalog);
}