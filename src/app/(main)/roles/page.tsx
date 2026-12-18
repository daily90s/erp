"use client";

import Button from "@/components/common/Button";
import PageHeader from "@/components/common/PageHeader";
import Pagination from "@/components/common/Pagination";

import { useWorkspaceTabStatus } from "@/features/workspace/hooks/useWorkspaceTabStatus";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import { useAuth } from "@/components/providers/AuthProvider";

import RoleSearch from "@/features/roles/components/RoleSearch";
import RoleTable from "@/features/roles/components/RoleTable";
import RoleForm from "@/features/roles/components/RoleForm";
import RoleInfo from "@/features/roles/components/RoleInfo";
import RoleInheritanceTransfer from "@/features/roles/components/RoleInheritanceTransfer";
import RoleChangeConfirmModal from "@/features/roles/components/RoleChangeConfirmModal";

import {
    getRolesApi,
    getRoleByIdApi,
    createRoleApi,
    updateRoleApi,
    deleteRoleApi,
    getRoleInheritancesApi,
    saveRoleInheritancesApi,
} from "@/features/roles/api";

import type {
    Role,
    RoleInheritance,
    CreateRoleRequest,
    UpdateRoleRequest,
} from "@/features/roles/types";

/**
 * 권한 관리 페이지
 *
 * - 권한 목록 및 상세 정보 조회
 * - 권한 코드 및 권한명 검색
 * - 상세 기능 권한에 따른 등록, 수정, 삭제
 * - 권한 활성 및 비활성 상태 변경
 * - 시스템 권한 보호
 * - 권한 상속 관계 조회 및 설정
 * - 상속 권한 다중 선택 및 일괄 저장
 * - 미저장 상속 변경사항 보호
 * - 페이지당 10건 표시
 */
export default function RolesPage() {

    // 공통 인증 Context
    const { hasPermission, hasRole } = useAuth();

    // ADMIN 권한 보유 여부
    const isAdmin = hasRole("ADMIN");

    // 권한 목록 및 상세 정보 조회 권한
    const canRead = hasPermission("SYS_PERMISSION_BUSINESS_READ");

    // 신규 권한 등록 권한
    const canCreate = hasPermission("SYS_PERMISSION_BUSINESS_CREATE");

    // 권한명 및 설명 수정 권한
    const canUpdate = hasPermission("SYS_PERMISSION_BUSINESS_UPDATE");

    // 권한 삭제 권한
    const canDelete = hasPermission("SYS_PERMISSION_BUSINESS_DELETE");

    // 권한 활성 및 비활성 상태 변경 권한
    const canUpdateStatus = hasPermission("SYS_PERMISSION_BUSINESS_UPDATE_STATUS");

    // 권한 상속 관계 추가 및 제거 권한
    const canUpdateInheritance = hasPermission("SYS_PERMISSION_BUSINESS_UPDATE_INHERITANCE");

    // 권한 목록 및 검색 상태
    const [roles, setRoles] = useState<Role[]>([]);
    const [keyword, setKeyword] = useState("");
    const [page, setPage] = useState(1);

    // 권한 목록에서 선택한 권한 ID
    const [selectedRoleId, setSelectedRoleId] =
        useState<number | null>(null);

    // 선택 권한 상세 정보
    const [roleDetail, setRoleDetail] =
        useState<Role | null>(null);

    // 권한 상세 정보 조회 상태
    const [detailLoading, setDetailLoading] =
        useState(false);

    // 권한 상세 정보 조회 오류
    const [detailError, setDetailError] =
        useState("");

    // 이전 상세 조회 요청의 응답 반영 방지
    const detailRequestIdRef = useRef(0);

    // 등록 및 수정 팝업 상태
    const [formOpen, setFormOpen] = useState(false);

    const [selectedRole, setSelectedRole] =
        useState<Role | null>(null);

    // 권한 목록 조회 및 오류 상태
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // 이전 목록 조회 요청의 응답 반영 방지
    const requestIdRef = useRef(0);

    // 상속 가능 권한
    const [availableRoles, setAvailableRoles] =
        useState<RoleInheritance[]>([]);

    // 마지막으로 저장된 상속 권한
    const [originalInheritedRoles, setOriginalInheritedRoles] =
        useState<RoleInheritance[]>([]);

    // 현재 편집 중인 상속 권한
    const [inheritedRoles, setInheritedRoles] =
        useState<RoleInheritance[]>([]);

    // 상속 가능 권한 체크박스 선택 상태
    const [
        selectedAvailableRoleIds,
        setSelectedAvailableRoleIds,
    ] = useState<number[]>([]);

    // 상속받는 권한 체크박스 선택 상태
    const [
        selectedInheritedRoleIds,
        setSelectedInheritedRoleIds,
    ] = useState<number[]>([]);

    // 상속 권한 검색어
    const [inheritanceKeyword, setInheritanceKeyword] =
        useState("");

    // 상속 정보 조회 상태
    const [inheritanceLoading, setInheritanceLoading] =
        useState(false);

    // 상속 정보 저장 상태
    const [inheritanceSaving, setInheritanceSaving] =
        useState(false);

    // 상속 정보 조회 오류
    const [inheritanceError, setInheritanceError] =
        useState("");

    // 상속 정보 조회가 완료된 권한 ID
    const [loadedInheritanceRoleId, setLoadedInheritanceRoleId] =
        useState<number | null>(null);

    // 미저장 변경사항 확인 대상 권한
    const [pendingRoleId, setPendingRoleId] =
        useState<number | null>(null);

    // 이전 상속 정보 조회 요청의 응답 반영 방지
    const inheritanceRequestIdRef = useRef(0);

    // 중복 상속 저장 방지
    const inheritanceSavingRef = useRef(false);

    // 권한 등록, 수정, 삭제 진행 상태
    const [roleMutating, setRoleMutating] =
        useState(false);

    // 권한 등록, 수정, 삭제 중복 요청 방지
    const roleMutatingRef = useRef(false);

    // 페이지당 표시 건수
    const pageSize = 10;

    /**
     * 시스템 권한 여부 확인
     *
     * - 시스템 권한 삭제 금지
     * - 시스템 권한 상태 변경 금지
     * - 시스템 권한 상속 설정 금지
     */
    const isSystemRole = useCallback(
        (role: Role): boolean => {
            return (
                role.is_system ||
                role.role_code === "ADMIN" ||
                role.role_code === "USER"
            );
        },
        []
    );

    /**
     * 선택 권한의 정보 수정 가능 여부 확인
     *
     * - 권한 조회 및 정보 수정 권한 필요
     * - USER 권한 수정 금지
     * - ADMIN 권한은 ADMIN 보유자만 수정 가능
     */
    const canEditRoleInfo = useCallback(
        (role: Role): boolean => {

            if (!canRead || !canUpdate) {
                return false;
            }

            if (role.role_code === "USER") {
                return false;
            }

            if (
                role.role_code === "ADMIN" &&
                !isAdmin
            ) {
                return false;
            }

            return true;

        },
        [canRead, canUpdate, isAdmin]
    );

    /**
     * 선택 권한의 상태 변경 가능 여부 확인
     *
     * - 권한 조회 및 상태 변경 권한 필요
     * - 시스템 권한 상태 변경 금지
     */
    const canEditRoleStatus = useCallback(
        (role: Role): boolean => {
            return (
                canRead &&
                canUpdateStatus &&
                !isSystemRole(role)
            );
        },
        [canRead, canUpdateStatus, isSystemRole]
    );

    /**
     * 권한 수정 팝업 접근 가능 여부 확인
     *
     * 정보 수정 또는 상태 변경 권한 중
     * 하나 이상 보유한 경우 접근 가능
     */
    const canEditRole = useCallback(
        (role: Role): boolean => {
            return (
                canEditRoleInfo(role) ||
                canEditRoleStatus(role)
            );
        },
        [canEditRoleInfo, canEditRoleStatus]
    );

    /**
     * 선택 권한의 삭제 가능 여부 확인
     *
     * - 권한 조회 및 삭제 권한 필요
     * - 시스템 권한 삭제 금지
     */
    const canDeleteRole = useCallback(
        (role: Role): boolean => {
            return (
                canRead &&
                canDelete &&
                !isSystemRole(role)
            );
        },
        [canRead, canDelete, isSystemRole]
    );

    /**
     * 선택 권한의 상속 설정 가능 여부 확인
     *
     * - 권한 조회 및 상속 설정 권한 필요
     * - 시스템 권한 상속 설정 금지
     */
    const canEditInheritance = useCallback(
        (role: Role): boolean => {
            return (
                canRead &&
                canUpdateInheritance &&
                !isSystemRole(role)
            );
        },
        [
            canRead,
            canUpdateInheritance,
            isSystemRole,
        ]
    );

    // 현재 선택된 권한의 상세 정보
    const currentRole =
        roleDetail?.role_id === selectedRoleId
            ? roleDetail
            : null;

    // 현재 선택 권한의 상속 정보 조회 완료 여부
    const hasLoadedInheritance =
        canRead &&
        currentRole !== null &&
        loadedInheritanceRoleId === selectedRoleId &&
        !inheritanceLoading &&
        !inheritanceError;

    // 현재 상속 권한 ID 목록
    const inheritedRoleIdSet = useMemo(
        () => new Set(
            inheritedRoles.map(
                (role) => role.role_id
            )
        ),
        [inheritedRoles]
    );

    // 기존 상속 권한 ID 목록
    const originalInheritedRoleIdSet = useMemo(
        () => new Set(
            originalInheritedRoles.map(
                (role) => role.role_id
            )
        ),
        [originalInheritedRoles]
    );

    /**
     * 현재 상속 가능 권한 목록
     *
     * - 이미 상속 중인 권한 제외
     * - 기존 상속 권한 제거 후 복원 가능
     * - 신규 비활성 권한 상속 방지
     */
    const visibleAvailableRoles = useMemo(() => {

        if (!hasLoadedInheritance) {
            return [];
        }

        const roleMap =
            new Map<number, RoleInheritance>();

        // 신규 상속 가능 권한
        for (const role of availableRoles) {

            if (role.use_yn === "Y") {
                roleMap.set(
                    role.role_id,
                    role
                );
            }
        }

        // 기존 상속 권한은 저장 전 제거 취소 가능
        for (const role of originalInheritedRoles) {

            roleMap.set(
                role.role_id,
                role
            );
        }

        // 현재 상속 중인 권한 제외 및 정렬
        return Array.from(roleMap.values())
            .filter(
                (role) =>
                    !inheritedRoleIdSet.has(
                        role.role_id
                    )
            )
            .sort(
                (a, b) =>
                    a.role_name.localeCompare(
                        b.role_name,
                        "ko"
                    ) ||
                    a.role_id - b.role_id
            );

    }, [
        hasLoadedInheritance,
        availableRoles,
        originalInheritedRoles,
        inheritedRoleIdSet,
    ]);

    /**
     * 상속 관계 변경 여부 확인
     *
     * 목록 순서와 관계없이
     * 기존 상속 권한과 현재 상속 권한의 ID 비교
     */
    const isInheritanceDirty = useMemo(() => {

        if (!hasLoadedInheritance) {
            return false;
        }

        // 상속 권한 개수 변경 확인
        if (
            inheritedRoleIdSet.size !==
            originalInheritedRoleIdSet.size
        ) {
            return true;
        }

        // 상속 권한 구성 변경 확인
        return inheritedRoles.some(
            (role) =>
                !originalInheritedRoleIdSet.has(
                    role.role_id
                )
        );

    }, [
        hasLoadedInheritance,
        inheritedRoleIdSet,
        originalInheritedRoleIdSet,
        inheritedRoles,
    ]);

    /** 업무 탭 작업 상태 연동 */
    useWorkspaceTabStatus({
        isDirty: isInheritanceDirty,
        isSaving: inheritanceSaving || roleMutating,
    });

    // 권한 상속 관계 편집 가능 여부
    const canManageInheritance =
        hasLoadedInheritance &&
        currentRole !== null &&
        canEditInheritance(currentRole) &&
        !inheritanceSaving &&
        !roleMutating &&
        !loading &&
        !detailLoading &&
        !error &&
        !detailError &&
        !formOpen &&
        pendingRoleId === null;

    /**
     * 권한 목록 새로고침
     */
    const fetchRoles = useCallback(async () => {

        // 새로운 조회 요청 번호 생성
        const requestId = ++requestIdRef.current;

        // 조회 권한이 없는 경우 API 호출 차단
        if (!canRead) {
            return;
        }

        // 권한 목록 API 호출
        // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
        await getRolesApi()
            .then((data) => {
                // 이전 조회 요청의 응답은 반영하지 않음
                if (requestId !== requestIdRef.current) {
                    return;
                }

                setRoles(data);
            })
            .catch((err: unknown) => {
                if (requestId !== requestIdRef.current) {
                    return;
                }

                setRoles([]);

                setError(
                    err instanceof Error
                        ? err.message
                        : "권한 목록을 불러오지 못했습니다."
                );
            })
            .finally(() => {
                if (requestId === requestIdRef.current) {
                    setLoading(false);
                }
            });

    }, [canRead]);

    async function loadRoles() {
        if (!canRead) return;
        setLoading(true);
        setError("");
        await fetchRoles();
    }

    /**
     * 선택 권한 상세 정보 조회
     */
    const fetchRoleDetail = useCallback(
        async (roleId: number) => {

            // 새로운 상세 조회 요청 번호 생성
            const requestId =
                ++detailRequestIdRef.current;

            // 조회 권한 확인
            if (!canRead) {
                return;
            }

            // 권한 상세 조회 API 호출
            // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
            await getRoleByIdApi(roleId)
                .then((data) => {
                    // 이전 요청 응답 반영 방지
                    if (
                        requestId !==
                        detailRequestIdRef.current
                    ) {
                        return;
                    }

                    setRoleDetail(data);
                })
                .catch((error: unknown) => {
                    // 이전 요청 오류 반영 방지
                    if (
                        requestId !==
                        detailRequestIdRef.current
                    ) {
                        return;
                    }

                    setRoleDetail(null);

                    setDetailError(
                        error instanceof Error
                            ? error.message
                            : "권한 상세 정보를 불러오지 못했습니다."
                    );
                })
                .finally(() => {
                    if (
                        requestId ===
                        detailRequestIdRef.current
                    ) {
                        setDetailLoading(false);
                    }
                });

        },
        [canRead]
    );

    /**
     * 선택 권한의 상속 정보 조회
     *
     * - 상속 가능 권한 조회
     * - 현재 상속받는 권한 조회
     * - 기존 상속 관계를 변경사항 비교 기준으로 저장
     */
    const fetchRoleInheritances = useCallback(
        async (roleId: number) => {

            // 새로운 상속 정보 조회 요청 번호 생성
            const requestId =
                ++inheritanceRequestIdRef.current;

            // 조회 권한 확인
            if (!canRead) {
                return;
            }


            // 권한 상속 정보 API 호출
            // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
            await getRoleInheritancesApi(roleId)
                .then((data) => {
                    // 이전 요청 응답 반영 방지
                    if (
                        requestId !==
                        inheritanceRequestIdRef.current
                    ) {
                        return;
                    }

                    // 상속 가능 권한 설정
                    setAvailableRoles(
                        data.available_roles
                    );

                    // 기존 상속 권한 설정
                    setOriginalInheritedRoles(
                        data.inherited_roles
                    );

                    // 현재 상속 권한 설정
                    setInheritedRoles(
                        data.inherited_roles
                    );

                    // 상속 정보 조회 완료 대상 설정
                    setLoadedInheritanceRoleId(roleId);
                })
                .catch((error: unknown) => {
                    if (
                        requestId !==
                        inheritanceRequestIdRef.current
                    ) {
                        return;
                    }

                    setAvailableRoles([]);
                    setOriginalInheritedRoles([]);
                    setInheritedRoles([]);

                    setInheritanceError(
                        error instanceof Error
                            ? error.message
                            : "권한 상속 정보를 불러오지 못했습니다."
                    );
                })
                .finally(() => {
                    if (
                        requestId ===
                        inheritanceRequestIdRef.current
                    ) {
                        setInheritanceLoading(false);
                    }
                });

        },
        [canRead]
    );

    /**
     * 페이지 최초 진입 및 조회 권한 변경 처리
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const roleListInputs = [canRead] as const;
    const [previousRoleList, setPreviousRoleList] =
        useState<typeof roleListInputs | null>(null);
    if (
        previousRoleList === null ||
        previousRoleList[0] !== canRead
    ) {
        setPreviousRoleList(roleListInputs);
        setRoles([]);
        setError("");
        setPage(1);
        setSelectedRoleId(null);
        setLoading(canRead);
    }
    /** 이전 목록 조회 응답이 반영되지 않도록 요청 번호를 갱신합니다. */
    const invalidateListRequest = useCallback(() => {
        requestIdRef.current++;
    }, []);

    useEffect(() => {
        invalidateListRequest();
        if (canRead) void fetchRoles();
        return invalidateListRequest;
    }, [canRead, fetchRoles, invalidateListRequest]);

    /**
     * 선택 권한 변경 및 목록 갱신 시
     * 권한 상세 정보 조회
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const roleDetailInputs = [canRead, selectedRoleId, roles, loading, error] as const;
    const [previousRoleDetail, setPreviousRoleDetail] =
        useState<typeof roleDetailInputs | null>(null);
    if (
        previousRoleDetail === null ||
        previousRoleDetail[0] !== canRead ||
        previousRoleDetail[1] !== selectedRoleId ||
        previousRoleDetail[2] !== roles ||
        previousRoleDetail[3] !== loading ||
        previousRoleDetail[4] !== error
    ) {
        setPreviousRoleDetail(roleDetailInputs);
        setRoleDetail(null);
        setDetailError("");
        const shouldLoad = canRead && selectedRoleId !== null && !loading && !error;
        const exists = shouldLoad && roles.some(role => role.role_id === selectedRoleId);
        setDetailLoading(exists);
        if (shouldLoad && !exists) {
            setSelectedRoleId(null);
        }
    }

    useEffect(() => {

        // 이전 상세 조회 요청 무효화
        detailRequestIdRef.current += 1;

        // 조회 권한 및 선택 권한 확인
        if (!canRead || selectedRoleId === null) {
            return;
        }

        // 권한 목록 조회 중에는 상세 조회 대기
        if (loading) {
            return;
        }

        // 목록 조회 실패 시 선택 상태 유지
        if (error) {
            return;
        }

        // 선택 권한이 현재 목록에 존재하는지 확인
        const exists = roles.some(
            (role) =>
                role.role_id === selectedRoleId
        );

        // 삭제 등으로 선택 권한이 존재하지 않는 경우
        if (!exists) {
            return;
        }

        // 선택 권한 상세 정보 조회
        void fetchRoleDetail(selectedRoleId);

        return () => {

            // 이전 상세 조회 요청 무효화
            detailRequestIdRef.current += 1;
        };

    }, [
        canRead,
        selectedRoleId,
        roles,
        loading,
        error,
        fetchRoleDetail,
    ]);

    /**
     * 선택 권한 변경 및 목록 갱신 시
     * 권한 상속 정보 조회
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const inheritanceLookupInputs = [canRead, selectedRoleId, roles, loading, error, isSystemRole] as const;
    const [previousInheritanceLookup, setPreviousInheritanceLookup] =
        useState<typeof inheritanceLookupInputs | null>(null);
    if (
        previousInheritanceLookup === null ||
        previousInheritanceLookup[0] !== canRead ||
        previousInheritanceLookup[1] !== selectedRoleId ||
        previousInheritanceLookup[2] !== roles ||
        previousInheritanceLookup[3] !== loading ||
        previousInheritanceLookup[4] !== error ||
        previousInheritanceLookup[5] !== isSystemRole
    ) {
        setPreviousInheritanceLookup(inheritanceLookupInputs);
        setAvailableRoles([]);
        setOriginalInheritedRoles([]);
        setInheritedRoles([]);
        setSelectedAvailableRoleIds([]);
        setSelectedInheritedRoleIds([]);
        setInheritanceKeyword("");
        setInheritanceError("");
        setLoadedInheritanceRoleId(null);
        setPendingRoleId(null);
        const target = roles.find(role => role.role_id === selectedRoleId);
        setInheritanceLoading(
            canRead && selectedRoleId !== null && !loading && !error &&
            !!target && !isSystemRole(target)
        );
    }

    useEffect(() => {

        // 이전 상속 정보 조회 요청 무효화
        inheritanceRequestIdRef.current += 1;

        // 조회 권한 및 선택 권한 확인
        if (
            !canRead ||
            selectedRoleId === null
        ) {
            return;
        }

        // 목록 조회 중이거나 조회 실패 시 호출 방지
        if (loading || error) {
            return;
        }

        // 선택 권한 확인
        const role = roles.find(
            (item) =>
                item.role_id === selectedRoleId
        );

        // 존재하지 않는 권한 및 시스템 권한 조회 제외
        if (!role || isSystemRole(role)) {
            return;
        }

        // 선택 권한의 상속 정보 조회
        void fetchRoleInheritances(
            selectedRoleId
        );

        return () => {

            // 이전 상속 정보 조회 요청 무효화
            inheritanceRequestIdRef.current += 1;
        };

    }, [
        canRead,
        selectedRoleId,
        roles,
        loading,
        error,
        isSystemRole,
        fetchRoleInheritances,
    ]);

    /**
     * 상속 설정 권한 변경 시 편집 상태 제어
     *
     * 상속 설정 권한을 상실한 경우
     * 저장하지 않은 변경사항 폐기
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const inheritancePermissionInputs = [canRead, canUpdateInheritance, originalInheritedRoles] as const;
    const [previousInheritancePermission, setPreviousInheritancePermission] =
        useState<typeof inheritancePermissionInputs | null>(null);
    if (
        previousInheritancePermission === null ||
        previousInheritancePermission[0] !== canRead ||
        previousInheritancePermission[1] !== canUpdateInheritance ||
        previousInheritancePermission[2] !== originalInheritedRoles
    ) {
        setPreviousInheritancePermission(inheritancePermissionInputs);
        if (!canRead || !canUpdateInheritance) {
            setInheritedRoles(originalInheritedRoles);
            setSelectedAvailableRoleIds([]);
            setSelectedInheritedRoleIds([]);
            setPendingRoleId(null);
        }
    }

    /**
     * 등록 및 수정 권한 변경 시 팝업 접근 제어
     */
    if (formOpen && ((selectedRole && !canEditRole(selectedRole)) ||
        (!selectedRole && (!canRead || !canCreate)))) {
        setFormOpen(false);
        if (selectedRole) setSelectedRole(null);
    }

    /**
     * 권한 목록 검색 결과
     *
     * 조회 권한이 있는 경우에만 목록 사용
     */
    const filteredRoles = useMemo(() => {

        if (!canRead) {
            return [];
        }

        const search = keyword.toLowerCase();

        return roles.filter((role) =>
            role.role_code.toLowerCase().includes(search) ||
            role.role_name.toLowerCase().includes(search)
        );

    }, [roles, keyword, canRead]);

    // 전체 페이지 수
    const totalPages = Math.max(
        1,
        Math.ceil(filteredRoles.length / pageSize)
    );

    // 현재 페이지 범위 보정
    const currentPage = Math.min(
        page,
        totalPages
    );

    // 현재 페이지에 표시할 권한 목록
    const pagedRoles = filteredRoles.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    );

    /**
     * 권한 목록 검색
     */
    function handleSearch(value: string) {

        if (!canRead) {
            return;
        }

        setKeyword(value.trim());
        setPage(1);
    }

    /**
     * 권한 목록 행 선택
     *
     * 미저장 상속 변경사항이 있는 경우
     * 변경사항 확인 모달 표시
     */
    function handleSelectRole(role: Role) {

        // 권한 조회 및 작업 진행 상태 확인
        if (
            !canRead ||
            loading ||
            error ||
            roleMutatingRef.current ||
            inheritanceSavingRef.current ||
            formOpen ||
            pendingRoleId !== null
        ) {
            return;
        }

        // 동일한 권한을 선택한 경우 처리하지 않음
        if (selectedRoleId === role.role_id) {
            return;
        }

        // 선택 대상 권한 존재 여부 확인
        if (
            !roles.some(
                (item) =>
                    item.role_id === role.role_id
            )
        ) {
            return;
        }

        // 미저장 상속 변경사항 확인
        if (isInheritanceDirty) {

            setPendingRoleId(
                role.role_id
            );

            return;
        }

        // 선택 권한 변경
        setSelectedRoleId(
            role.role_id
        );
    }

    /**
     * 상속 가능 권한 체크박스 선택
     */
    function handleToggleAvailableRole(
        roleId: number
    ) {

        // 상속 설정 가능 여부 확인
        if (!canManageInheritance) {
            return;
        }

        // 상속 가능 권한 목록 존재 여부 확인
        if (
            !visibleAvailableRoles.some(
                (role) =>
                    role.role_id === roleId
            )
        ) {
            return;
        }

        // 선택 상태 변경
        setSelectedAvailableRoleIds((previous) =>
            previous.includes(roleId)
                ? previous.filter(
                    (id) => id !== roleId
                )
                : [...previous, roleId]
        );
    }

    /**
     * 상속받는 권한 체크박스 선택
     */
    function handleToggleInheritedRole(
        roleId: number
    ) {

        // 상속 설정 가능 여부 확인
        if (!canManageInheritance) {
            return;
        }

        // 현재 상속 권한 존재 여부 확인
        if (!inheritedRoleIdSet.has(roleId)) {
            return;
        }

        // 선택 상태 변경
        setSelectedInheritedRoleIds((previous) =>
            previous.includes(roleId)
                ? previous.filter(
                    (id) => id !== roleId
                )
                : [...previous, roleId]
        );
    }

    /**
     * 선택 권한 상속 추가
     *
     * - 자기 자신 상속 금지
     * - ADMIN 및 USER 상속 금지
     * - 신규 비활성 권한 상속 금지
     * - 기존 상속 권한 제거 취소 허용
     */
    function handleAddInheritance() {

        if (!canManageInheritance) {
            return;
        }

        // 선택된 상속 가능 권한 ID
        const selectedIds = new Set(
            selectedAvailableRoleIds
        );

        // 실제 상속 추가 대상 권한
        const addedRoles =
            visibleAvailableRoles.filter(
                (role) =>
                    selectedIds.has(role.role_id) &&
                    role.role_id !== selectedRoleId &&
                    !["ADMIN", "USER"].includes(
                        role.role_code
                    ) &&
                    (
                        role.use_yn === "Y" ||
                        originalInheritedRoleIdSet.has(
                            role.role_id
                        )
                    )
            );

        if (addedRoles.length === 0) {
            return;
        }

        // 현재 상속 권한 목록에 추가
        setInheritedRoles((previous) => {

            // 중복 상속 방지를 위한 Map 구성
            const roleMap = new Map(
                previous.map(
                    (role) => [
                        role.role_id,
                        role,
                    ]
                )
            );

            for (const role of addedRoles) {

                roleMap.set(
                    role.role_id,
                    role
                );
            }

            // 권한명 및 권한 ID 기준 정렬
            return Array.from(roleMap.values())
                .sort(
                    (a, b) =>
                        a.role_name.localeCompare(
                            b.role_name,
                            "ko"
                        ) ||
                        a.role_id - b.role_id
                );
        });

        // 상속 가능 권한 선택 상태 초기화
        setSelectedAvailableRoleIds([]);
    }

    /**
     * 선택 권한 상속 제거
     */
    function handleRemoveInheritance() {

        if (!canManageInheritance) {
            return;
        }

        // 선택된 상속 권한 ID
        const selectedIds = new Set(
            selectedInheritedRoleIds
        );

        // 선택 권한을 현재 상속 목록에서 제거
        setInheritedRoles((previous) =>
            previous.filter(
                (role) =>
                    !selectedIds.has(
                        role.role_id
                    )
            )
        );

        // 상속받는 권한 선택 상태 초기화
        setSelectedInheritedRoleIds([]);
    }

    /**
     * 상속 변경사항 초기화
     *
     * 마지막으로 저장된 상속 관계로 복원
     */
    function handleResetInheritance() {

        if (
            !canManageInheritance ||
            !isInheritanceDirty
        ) {
            return;
        }

        // 기존 상속 관계 복원
        setInheritedRoles(
            originalInheritedRoles
        );

        // 체크박스 선택 상태 초기화
        setSelectedAvailableRoleIds([]);
        setSelectedInheritedRoleIds([]);
    }

    /**
     * 상속 관계 일괄 저장
     *
     * - 기존 상속 권한 ID 전달
     * - 변경된 상속 권한 ID 전달
     * - 서버에서 상속 관계 변경사항 검증
     * - 저장 성공 시 비교 기준 갱신
     *
     * @returns 저장 성공 여부
     */
    async function handleSaveInheritance():
        Promise<boolean> {

        // 상속 설정 권한 및 조회 상태 확인
        if (
            !canRead ||
            !currentRole ||
            !canEditInheritance(currentRole) ||
            !hasLoadedInheritance ||
            loading ||
            detailLoading ||
            error ||
            detailError ||
            roleMutatingRef.current ||
            inheritanceSavingRef.current ||
            formOpen
        ) {
            return false;
        }

        // 변경사항이 없는 경우 저장 생략
        if (!isInheritanceDirty) {
            return true;
        }

        // 저장 대상 권한 ID
        const roleId = currentRole.role_id;

        // 현재 상속 정보 조회 요청 번호
        const requestId =
            inheritanceRequestIdRef.current;

        // 기존 상속 권한 ID 목록
        const originalRoleIds =
            originalInheritedRoles.map(
                (role) => role.role_id
            );

        // 저장 대상 상속 권한 목록
        const savedRoles = [
            ...inheritedRoles,
        ];

        // 변경된 상속 권한 ID 목록
        const targetRoleIds =
            savedRoles.map(
                (role) => role.role_id
            );

        // 중복 저장 방지
        inheritanceSavingRef.current = true;
        setInheritanceSaving(true);

        try {

            // 상속 관계 일괄 저장 API 호출
            await saveRoleInheritancesApi(
                roleId,
                originalRoleIds,
                targetRoleIds
            );

            // 조회 대상 변경 시 이전 응답 반영 방지
            if (
                requestId !==
                inheritanceRequestIdRef.current
            ) {
                return false;
            }

            const savedRoleIdSet =
                new Set(targetRoleIds);

            // 저장 후 상속 가능 권한 목록 갱신
            setAvailableRoles((previous) => {

                const roleMap =
                    new Map<number, RoleInheritance>();

                for (const role of [
                    ...previous,
                    ...originalInheritedRoles,
                ]) {

                    // 비활성 권한 및 현재 상속 권한 제외
                    if (
                        role.use_yn === "Y" &&
                        !savedRoleIdSet.has(
                            role.role_id
                        )
                    ) {
                        roleMap.set(
                            role.role_id,
                            role
                        );
                    }
                }

                return Array.from(
                    roleMap.values()
                );
            });

            // 저장된 상속 관계를 새로운 비교 기준으로 설정
            setOriginalInheritedRoles(savedRoles);
            setInheritedRoles(savedRoles);

            // 체크박스 선택 상태 초기화
            setSelectedAvailableRoleIds([]);
            setSelectedInheritedRoleIds([]);

            alert(
                "권한 상속 설정이 저장되었습니다."
            );

            return true;

        } catch (error) {

            // 저장 실패 시 기존 변경사항 유지
            alert(
                error instanceof Error
                    ? error.message
                    : "권한 상속 설정 저장에 실패했습니다."
            );

            return false;

        } finally {

            inheritanceSavingRef.current = false;
            setInheritanceSaving(false);
        }
    }

    /**
     * 권한 선택 변경 취소
     *
     * 현재 선택 권한 및 변경사항 유지
     */
    function handleCancelRoleChange() {

        if (inheritanceSavingRef.current) {
            return;
        }

        setPendingRoleId(null);
    }

    /**
     * 상속 변경사항 폐기 후 권한 선택 변경
     */
    function handleDiscardRoleChange() {

        if (
            !canRead ||
            inheritanceSavingRef.current ||
            pendingRoleId === null
        ) {
            return;
        }

        // 이동 대상 권한 ID
        const targetRoleId = pendingRoleId;

        // 이동 대상 권한 존재 여부 확인
        if (
            !roles.some(
                (role) =>
                    role.role_id === targetRoleId
            )
        ) {
            setPendingRoleId(null);
            return;
        }

        // 기존 상속 관계 복원
        setInheritedRoles(
            originalInheritedRoles
        );

        // 체크박스 선택 상태 초기화
        setSelectedAvailableRoleIds([]);
        setSelectedInheritedRoleIds([]);

        // 변경사항 확인 모달 닫기
        setPendingRoleId(null);

        // 선택 권한 변경
        setSelectedRoleId(targetRoleId);
    }

    /**
     * 상속 변경사항 저장 후 권한 선택 변경
     *
     * 저장에 실패한 경우 현재 선택 권한 유지
     */
    async function handleSaveAndChangeRole() {

        if (
            pendingRoleId === null ||
            inheritanceSavingRef.current
        ) {
            return;
        }

        // 이동 대상 권한 ID
        const targetRoleId = pendingRoleId;

        // 현재 상속 정보 조회 요청 번호
        const requestId =
            inheritanceRequestIdRef.current;

        // 상속 변경사항 저장
        const success =
            await handleSaveInheritance();

        // 저장 실패 또는 조회 대상 변경 시 이동 방지
        if (
            !success ||
            requestId !==
            inheritanceRequestIdRef.current
        ) {
            return;
        }

        // 변경사항 확인 모달 닫기
        setPendingRoleId(null);

        // 선택 권한 변경
        setSelectedRoleId(targetRoleId);
    }

    /**
     * 등록 모달 열기
     */
    function handleOpenCreate() {

        // 권한 조회 및 등록 권한 확인
        if (
            !canRead ||
            !canCreate ||
            loading ||
            roleMutatingRef.current ||
            inheritanceSavingRef.current ||
            pendingRoleId !== null ||
            formOpen
        ) {
            return;
        }

        // 목록 갱신에 따른 상속 변경사항 유실 방지
        if (isInheritanceDirty) {

            alert(
                "권한 상속 변경사항을 먼저 저장하거나 초기화해 주세요."
            );

            return;
        }

        setSelectedRole(null);
        setFormOpen(true);
    }

    /**
     * 수정 모달 열기
     *
     * 정보 수정 및 상태 변경 권한에 따른 접근 제어
     */
    function handleOpenEdit(role: Role) {

        // 선택 권한 수정 가능 여부 및 작업 상태 확인
        if (
            !canEditRole(role) ||
            loading ||
            detailLoading ||
            error ||
            detailError ||
            roleMutatingRef.current ||
            inheritanceSavingRef.current ||
            pendingRoleId !== null ||
            formOpen
        ) {
            return;
        }

        // 현재 선택 권한과 상세 정보 일치 여부 확인
        if (
            role.role_id !== selectedRoleId ||
            !currentRole
        ) {
            return;
        }

        // 목록 갱신에 따른 상속 변경사항 유실 방지
        if (isInheritanceDirty) {

            alert(
                "권한 상속 변경사항을 먼저 저장하거나 초기화해 주세요."
            );

            return;
        }

        // 수정 팝업에 권한 상세 정보 전달
        setSelectedRole(currentRole);
        setFormOpen(true);
    }

    /**
     * 등록 및 수정 모달 닫기
     */
    function handleCloseForm() {

        setFormOpen(false);
        setSelectedRole(null);
    }

    /**
     * 권한 등록
     */
    async function handleCreate(
        data: CreateRoleRequest
    ) {

        // 권한 조회 및 등록 권한 확인
        if (!canRead || !canCreate) {
            throw new Error(
                "권한 등록 권한이 없습니다."
            );
        }

        // 비활성 권한 등록 권한 확인
        if (
            data.use_yn === "N" &&
            !canUpdateStatus
        ) {
            throw new Error(
                "권한 상태 변경 권한이 없습니다."
            );
        }

        // 중복 작업 및 미저장 변경사항 확인
        if (
            roleMutatingRef.current ||
            inheritanceSavingRef.current ||
            isInheritanceDirty
        ) {
            throw new Error(
                "현재 진행 중인 작업을 먼저 완료해 주세요."
            );
        }

        // 권한 등록 작업 시작
        roleMutatingRef.current = true;
        setRoleMutating(true);

        try {

            // 권한 등록 API 호출
            await createRoleApi(data);

            // 등록 팝업 닫기
            handleCloseForm();

            alert("권한이 등록되었습니다.");

            // 등록 후 권한 목록 새로고침
            await loadRoles();

        } finally {

            // 권한 등록 작업 종료
            roleMutatingRef.current = false;
            setRoleMutating(false);
        }
    }

    /**
     * 권한 정보 및 상태 수정
     *
     * - 등록된 권한 코드 변경 금지
     * - 실제 정보 변경 여부에 따른 권한 확인
     * - 실제 상태 변경 여부에 따른 권한 확인
     * - 시스템 권한 보호
     */
    async function handleUpdate(
        roleId: number,
        data: UpdateRoleRequest
    ) {

        // 수정 대상 권한 확인
        if (
            !selectedRole ||
            selectedRole.role_id !== roleId ||
            selectedRoleId !== roleId
        ) {
            throw new Error(
                "수정 대상 권한이 올바르지 않습니다."
            );
        }

        // 선택 권한 수정 가능 여부 확인
        if (!canEditRole(selectedRole)) {
            throw new Error(
                "권한 수정 권한이 없습니다."
            );
        }

        // 등록된 권한 코드 변경 방지
        if (
            data.role_code !==
            selectedRole.role_code
        ) {
            throw new Error(
                "등록된 권한 코드는 변경할 수 없습니다."
            );
        }

        // 실제 권한 정보 변경 여부
        const isInfoChanged =
            data.role_name !==
            selectedRole.role_name ||
            (
                data.role_description !== undefined &&
                data.role_description !==
                selectedRole.role_description
            );

        // 실제 권한 상태 변경 여부
        const isStatusChanged =
            data.use_yn !== undefined &&
            data.use_yn !== selectedRole.use_yn;

        // 권한 정보 수정 권한 확인
        if (
            isInfoChanged &&
            !canEditRoleInfo(selectedRole)
        ) {
            throw new Error(
                "권한 정보 수정 권한이 없습니다."
            );
        }

        // 권한 상태 변경 권한 확인
        if (
            isStatusChanged &&
            !canEditRoleStatus(selectedRole)
        ) {
            throw new Error(
                "권한 상태 변경 권한이 없습니다."
            );
        }

        // 변경사항이 없는 경우 수정 생략
        if (
            !isInfoChanged &&
            !isStatusChanged
        ) {
            return;
        }

        // 중복 작업 및 미저장 변경사항 확인
        if (
            roleMutatingRef.current ||
            inheritanceSavingRef.current ||
            isInheritanceDirty
        ) {
            throw new Error(
                "현재 진행 중인 작업을 먼저 완료해 주세요."
            );
        }

        // 권한 수정 작업 시작
        roleMutatingRef.current = true;
        setRoleMutating(true);

        try {

            // 권한 수정 API 호출
            await updateRoleApi(
                roleId,
                data
            );

            // 수정 팝업 닫기
            handleCloseForm();

            alert("권한이 수정되었습니다.");

            // 수정 후 권한 목록 새로고침
            await loadRoles();

        } finally {

            // 권한 수정 작업 종료
            roleMutatingRef.current = false;
            setRoleMutating(false);
        }
    }

    /**
     * 권한 삭제
     *
     * - 권한 조회 및 삭제 권한 확인
     * - 시스템 권한 삭제 방지
     * - 미저장 상속 변경사항 보호
     * - 삭제 성공 시 선택 권한 초기화
     */
    async function handleDelete(role: Role) {

        // 권한 조회 및 삭제 권한 확인
        if (!canDeleteRole(role)) {

            alert(
                "삭제할 수 없는 권한이거나 삭제 권한이 없습니다."
            );

            return;
        }

        // 조회 및 작업 진행 상태 확인
        if (
            loading ||
            detailLoading ||
            error ||
            detailError ||
            roleMutatingRef.current ||
            inheritanceSavingRef.current ||
            pendingRoleId !== null ||
            formOpen
        ) {
            return;
        }

        // 현재 선택 권한과 삭제 대상 일치 여부 확인
        if (
            role.role_id !== selectedRoleId ||
            currentRole?.role_id !== role.role_id
        ) {
            return;
        }

        // 미저장 상속 변경사항 보호
        if (isInheritanceDirty) {

            alert(
                "권한 상속 변경사항을 먼저 저장하거나 초기화해 주세요."
            );

            return;
        }

        // 삭제 확인
        const confirmed = window.confirm(
            `[${role.role_name}] 권한을 삭제하시겠습니까?`
        );

        if (!confirmed) {
            return;
        }

        // 권한 삭제 작업 시작
        roleMutatingRef.current = true;
        setRoleMutating(true);

        try {

            // 권한 삭제 API 호출
            await deleteRoleApi(
                role.role_id
            );

            // 삭제된 권한 선택 해제
            setSelectedRoleId(null);

            alert("권한이 삭제되었습니다.");

            // 삭제 후 권한 목록 새로고침
            await loadRoles();

        } catch (error) {

            alert(
                error instanceof Error
                    ? error.message
                    : "권한 삭제 중 오류가 발생했습니다."
            );

        } finally {

            // 권한 삭제 작업 종료
            roleMutatingRef.current = false;
            setRoleMutating(false);
        }
    }

    return (
        <section className="management-page flex h-full min-h-0 w-full flex-col">

            {/* 페이지 제목 */}
            <PageHeader title="권한 관리" />

            {/* 권한 관리 화면 */}
            {canRead && (

                <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)] gap-4">

                    {/* 좌측 권한 목록 영역 */}
                    <div className="flex min-h-0 min-w-0 flex-col gap-4 rounded-lg border border-gray-200 bg-white p-4">

                        {/* 권한 목록 제목 및 등록 버튼 */}
                        <div className="flex items-center justify-between gap-2">

                            <div className="flex items-center gap-2">

                                <h2 className="text-base font-semibold text-gray-900">
                                    권한 목록
                                </h2>

                                <span className="text-sm text-gray-500">
                                    총 {roles.length}개
                                </span>

                            </div>

                            {/* 권한 등록 버튼 */}
                            {canCreate && (
                                <Button
                                    type="button"
                                    variant="primary"
                                    disabled={
                                        loading ||
                                        roleMutating ||
                                        inheritanceSaving ||
                                        pendingRoleId !== null ||
                                        formOpen
                                    }
                                    onClick={handleOpenCreate}
                                >
                                    권한 등록
                                </Button>
                            )}

                        </div>

                        {/* 권한 검색 */}
                        <RoleSearch
                            onSearch={handleSearch}
                        />

                        {/* 오류 메시지 */}
                        {error && (
                            <p
                                className="error-message"
                                role="alert"
                            >
                                {error}
                            </p>
                        )}

                        {/* 권한 목록 */}
                        <div className="min-h-0 flex-1 overflow-auto">

                            {loading ? (

                                <p className="loading-message">
                                    조회 중입니다...
                                </p>

                            ) : (

                                <RoleTable
                                    roles={pagedRoles}
                                    selectedRoleId={selectedRoleId}
                                    onSelect={handleSelectRole}
                                />

                            )}

                        </div>

                        {/* 페이지네이션 */}
                        <Pagination
                            currentPage={currentPage}
                            totalPages={totalPages}
                            totalCount={filteredRoles.length}
                            countLabel="총"
                            mode="summary"
                            onPageChange={setPage}
                        />

                    </div>

                    {/* 우측 권한 상세 및 상속 설정 영역 */}
                    <div className="flex min-h-0 min-w-0 flex-col gap-4">

                        {/* 권한 상세 정보 영역 */}
                        <RoleInfo
                            role={currentRole}
                            loading={
                                loading ||
                                detailLoading
                            }
                            error={
                                error ||
                                detailError
                            }
                            canUpdate={
                                currentRole !== null &&
                                canEditRole(currentRole) &&
                                !roleMutating &&
                                !inheritanceSaving &&
                                pendingRoleId === null &&
                                !formOpen
                            }
                            canDelete={
                                currentRole !== null &&
                                canDeleteRole(currentRole) &&
                                !roleMutating &&
                                !inheritanceSaving &&
                                pendingRoleId === null &&
                                !formOpen
                            }
                            onEdit={handleOpenEdit}
                            onDelete={handleDelete}
                        />

                        {/* 권한 상속 설정 영역 */}
                        <RoleInheritanceTransfer
                            hasSelectedRole={
                                selectedRoleId !== null
                            }
                            isSystemRole={
                                currentRole !== null &&
                                isSystemRole(currentRole)
                            }
                            loading={
                                loading ||
                                detailLoading ||
                                inheritanceLoading ||
                                (
                                    selectedRoleId !== null &&
                                    !error &&
                                    !detailError &&
                                    !inheritanceError &&
                                    (
                                        currentRole === null ||
                                        (
                                            !isSystemRole(currentRole) &&
                                            !hasLoadedInheritance
                                        )
                                    )
                                )
                            }
                            saving={
                                inheritanceSaving ||
                                roleMutating ||
                                formOpen ||
                                pendingRoleId !== null
                            }
                            error={
                                error ||
                                detailError ||
                                inheritanceError
                            }
                            canUpdate={
                                currentRole !== null &&
                                canEditInheritance(currentRole)
                            }
                            isDirty={isInheritanceDirty}
                            availableRoles={
                                visibleAvailableRoles
                            }
                            inheritedRoles={
                                hasLoadedInheritance
                                    ? inheritedRoles
                                    : []
                            }
                            selectedAvailableRoleIds={
                                selectedAvailableRoleIds
                            }
                            selectedInheritedRoleIds={
                                selectedInheritedRoleIds
                            }
                            keyword={inheritanceKeyword}
                            onKeywordChange={
                                setInheritanceKeyword
                            }
                            onToggleAvailableRole={
                                handleToggleAvailableRole
                            }
                            onToggleInheritedRole={
                                handleToggleInheritedRole
                            }
                            onAdd={handleAddInheritance}
                            onRemove={handleRemoveInheritance}
                            onReset={handleResetInheritance}
                            onSave={handleSaveInheritance}
                        />

                    </div>

                </div>

            )}

            {/* 권한 등록 및 수정 팝업 */}
            {canRead &&
                formOpen &&
                (
                    selectedRole
                        ? canEditRole(selectedRole)
                        : canCreate
                ) && (

                    <RoleForm
                        key={
                            selectedRole?.role_id ??
                            "create"
                        }
                        role={selectedRole}
                        canCreate={canCreate}
                        canUpdate={
                            selectedRole !== null &&
                            canEditRoleInfo(selectedRole)
                        }
                        canUpdateStatus={
                            selectedRole
                                ? canEditRoleStatus(
                                    selectedRole
                                )
                                : canUpdateStatus
                        }
                        onClose={handleCloseForm}
                        onCreate={handleCreate}
                        onUpdate={handleUpdate}
                    />

                )}

            {/* 권한 선택 변경 확인 모달 */}
            <RoleChangeConfirmModal
                open={
                    canRead &&
                    canUpdateInheritance &&
                    pendingRoleId !== null
                }
                saving={inheritanceSaving}
                onCancel={handleCancelRoleChange}
                onDiscard={handleDiscardRoleChange}
                onSave={handleSaveAndChangeRole}
            />

        </section>
    );
}
