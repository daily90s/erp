"use client";

import PageHeader from "@/components/common/PageHeader";

import { useAuth } from "@/components/providers/AuthProvider";

import {
    Suspense,
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import { useSearchParams } from "next/navigation";

import type {
    UserRoleUser,
    UserRole,
} from "@/features/user-roles/types";

import {
    getUserRoleUsersApi,
    getAssignableRolesApi,
    getUserRolesApi,
    saveUserRolesApi,
} from "@/features/user-roles/api";

import UserRoleUserList
    from "@/features/user-roles/components/UserRoleUserList";

import UserRoleUserInfo
    from "@/features/user-roles/components/UserRoleUserInfo";

import UserRoleTransfer
    from "@/features/user-roles/components/UserRoleTransfer";

import UserRoleChangeConfirmModal
    from "@/features/user-roles/components/UserRoleChangeConfirmModal";

import {
    useWorkspaceTabStatus,
} from "@/features/workspace/hooks/useWorkspaceTabStatus";

import {
    useOptionalWorkspaceTab,
} from "@/features/workspace/context";

/**
 * 사용자 권한 관리 페이지
 *
 * - 좌측 사용자 목록 및 검색
 * - 우측 상단 선택 사용자 정보
 * - 우측 하단 권한 설정
 * - 사용자 권한 부여 및 해제
 * - 권한 변경사항 일괄 저장
 */
function UserRolesPageContent() {

    // 공통 인증 Context
    const { user, hasPermission, hasRole } = useAuth();

    // 사용자 권한 조회 권한
    const canRead = hasPermission("SYS_PERMISSION_USER_READ");

    // 관리자 권한 보유 여부
    const isAdmin = hasRole("ADMIN");

    // 권한 부여 및 해제 권한
    const canAssign = hasPermission("SYS_PERMISSION_USER_ASSIGN");
    const canRemove = hasPermission("SYS_PERMISSION_USER_REMOVE");
    const currentUserId = user?.userId ?? null;

    // 전체 사용자 목록
    const [users, setUsers] = useState<UserRoleUser[]>([]);

    // 사용자 목록 조회 상태
    const [loading, setLoading] = useState(true);

    // 사용자 검색어
    const [searchKeyword, setSearchKeyword] = useState("");

    // 현재 선택된 사용자 ID
    const [selectedUserId, setSelectedUserId] =
        useState<number | null>(null);

    // 변경 예정 사용자 ID
    const [pendingUserId, setPendingUserId] =
        useState<number | null>(null);

    /**
     * 현재 선택된 사용자 정보
     *
     * 별도의 사용자 정보 상태를 생성하지 않고
     * 전체 사용자 목록에서 선택된 사용자 정보를 조회합니다.
     */
    const selectedUser =
        users.find(
            (item) => item.user_id === selectedUserId
        ) ?? null;

    // URL Query Parameter 조회
    const searchParams = useSearchParams();

    // 개별 업무 탭 Context 조회
    const workspaceTab = useOptionalWorkspaceTab();

    // 업무 탭별 사용자 ID 조회
    const requestedUserId = workspaceTab
        ? workspaceTab.params.userId ?? null
        : searchParams.get("userId");

    // 이전 조회 요청 응답 반영 방지
    const requestIdRef = useRef(0);

    // URL을 통한 사용자 자동 선택 처리 여부
    const [processedUserId, setProcessedUserId] =
        useState<string | null>(null);

    // 이전 권한 조회 요청 응답 반영 방지
    const roleRequestIdRef = useRef(0);

    // 부여 가능한 전체 권한 목록
    const [assignableRoles, setAssignableRoles] =
        useState<UserRole[]>([]);

    // 사용자에게 직접 부여된 권한 목록
    const [assignedRoles, setAssignedRoles] =
        useState<UserRole[]>([]);

    // 최초 보유 권한 및 체크박스 선택 상태
    const [originalAssignedRoles, setOriginalAssignedRoles] =
        useState<UserRole[]>([]);

    const [selectedAvailableRoleIds, setSelectedAvailableRoleIds] =
        useState<number[]>([]);

    const [selectedAssignedRoleIds, setSelectedAssignedRoleIds] =
        useState<number[]>([]);

    // 권한 목록 조회 상태
    const [rolesLoading, setRolesLoading] =
        useState(false);

    // 권한 저장 상태
    const [saving, setSaving] = useState(false);

    // 중복 저장 요청 방지
    const savingRef = useRef(false);

    // 공통 권한 검색어
    const [roleSearchKeyword, setRoleSearchKeyword] =
        useState("");

    // 권한 조회가 완료된 사용자 ID
    const [loadedRoleUserId, setLoadedRoleUserId] =
        useState<number | null>(null);

    // 권한 조회 결과가 현재 선택 사용자와 일치하는지 확인
    const hasLoadedRoles =
        canRead &&
        selectedUserId !== null &&
        loadedRoleUserId === selectedUserId;

    // 비활성 ADMIN도 보호하며, 원본 직접 부여 ROLE을 기준으로 판정합니다.
    const isProtectedTarget = !isAdmin && hasLoadedRoles && originalAssignedRoles.some(
        (role) => role.role_code === "ADMIN"
    );

    // 현재 선택 사용자의 보유 권한만 표시
    const visibleAssignedRoles =
        hasLoadedRoles ? assignedRoles : [];

    // 이미 보유한 권한 ID
    const assignedRoleIds = new Set(
        visibleAssignedRoles.map((role) => role.role_id)
    );

    // 최초 보유 권한 ID 및 임시 해제 취소용 권한 목록
    const originalRoleIds = new Set(
        originalAssignedRoles.map((role) => role.role_id)
    );

    const roleMap = new Map<number, UserRole>();

    assignableRoles.forEach((role) =>
        roleMap.set(role.role_id, role)
    );

    originalAssignedRoles.forEach((role) => {
        if (!roleMap.has(role.role_id)) {
            roleMap.set(role.role_id, role);
        }
    });

    // 현재 보유하지 않은 권한 목록
    const availableRoles = hasLoadedRoles
        ? Array.from(roleMap.values()).filter(
            (role) => !assignedRoleIds.has(role.role_id)
        )
        : [];

    // 최초 권한과 임시 권한의 ID 집합 비교
    const isDirty = hasLoadedRoles && !isProtectedTarget && (
        originalRoleIds.size !== assignedRoleIds.size ||
        Array.from(originalRoleIds).some(
            (id) => !assignedRoleIds.has(id)
        )
    );

    /**
     * 업무 탭 작업 상태 연동
     */
    useWorkspaceTabStatus({
        isDirty: isDirty,
        isSaving: saving,
    });

    /**
     * 사용자 변경 요청
     *
     * - 동일 사용자 재선택 방지
     * - 저장 중 사용자 변경 방지
     * - 미저장 변경사항 존재 시 확인 팝업 표시
     * - 변경사항이 없으면 즉시 사용자 변경
     */
    const requestUserChange = useCallback((
        targetUserId: number
    ) => {

        if (!canRead || savingRef.current) {
            return;
        }

        // 현재 선택된 사용자는 다시 선택하지 않음
        if (targetUserId === selectedUserId) {
            return;
        }

        // 미저장 변경사항 확인
        if (isDirty) {

            setPendingUserId(targetUserId);
            return;

        }

        // 변경사항이 없는 경우 즉시 이동
        setPendingUserId(null);
        setSelectedUserId(targetUserId);

    }, [
        canRead,
        selectedUserId,
        isDirty,
    ]);

    /**
     * 사용자 권한 관리 대상 사용자 목록 조회
     */
    const fetchUsers = useCallback(async () => {

        const requestId = ++requestIdRef.current;

        // 조회 권한이 없는 경우 API 호출 차단
        if (!canRead) {
            return;
        }

        // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
        await getUserRoleUsersApi()
            .then((data) => {
                // 이전 요청의 응답은 반영하지 않음
                if (requestId !== requestIdRef.current) {
                    return;
                }

                setUsers(data);
            })
            .catch((error: unknown) => {
                if (requestId !== requestIdRef.current) {
                    return;
                }

                setUsers([]);

                console.error(
                    "사용자 권한 관리 목록 조회 오류:",
                    error
                );

                alert(
                    error instanceof Error
                        ? error.message
                        : "사용자 목록 조회 중 오류가 발생했습니다."
                );
            })
            .finally(() => {
                if (requestId === requestIdRef.current) {
                    setLoading(false);
                }
            });

    }, [canRead]);

    /**
     * 선택 사용자의 권한 목록 조회
     *
     * - 부여 가능 권한 목록 조회
     * - 사용자 보유 권한 목록 조회
     * - 두 API 병렬 호출
     *
     * @param userId 선택 사용자 ID
     */
    const fetchRoles = useCallback(async (
        userId: number
    ) => {

        const requestId = ++roleRequestIdRef.current;

        if (!canRead) {
            return;
        }

        // 부여 가능 권한 및 보유 권한 병렬 조회
        // 서버 응답이 완료된 후에만 화면 상태를 갱신합니다.
        await Promise.all([
            getAssignableRolesApi(),
            getUserRolesApi(userId),
        ])
            .then(([availableData, assignedData]) => {
                // 이전 사용자 조회 요청은 반영하지 않음
                if (requestId !== roleRequestIdRef.current) {
                    return;
                }

                // 부여 가능한 전체 권한
                setAssignableRoles(availableData);

                // 직접 부여된 권한 상세정보 추출
                const loadedAssignedRoles =
                    assignedData.map((item) => item.roles);

                setOriginalAssignedRoles(loadedAssignedRoles);
                setAssignedRoles(loadedAssignedRoles);

                // 조회 완료 사용자 ID 기록
                setLoadedRoleUserId(userId);
            })
            .catch((error: unknown) => {
                if (requestId !== roleRequestIdRef.current) {
                    return;
                }

                setAssignableRoles([]);
                setAssignedRoles([]);
                setOriginalAssignedRoles([]);
                setLoadedRoleUserId(null);

                console.error(
                    "사용자 권한 목록 조회 오류:",
                    error
                );

                alert(
                    error instanceof Error
                        ? error.message
                        : "권한 목록 조회 중 오류가 발생했습니다."
                );
            })
            .finally(() => {
                if (requestId === roleRequestIdRef.current) {
                    setRolesLoading(false);
                }
            });

    }, [canRead]);

    /**
     * 페이지 최초 진입 및 조회 권한 변경 처리
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const userLookupInputs = [canRead] as const;
    const [previousUserLookup, setPreviousUserLookup] =
        useState<typeof userLookupInputs | null>(null);
    if (
        previousUserLookup === null ||
        previousUserLookup[0] !== canRead
    ) {
        setPreviousUserLookup(userLookupInputs);
        setUsers([]);
        setSelectedUserId(null);
        setProcessedUserId(null);
        setLoading(canRead);
    }
    /** 이전 목록 조회 응답이 반영되지 않도록 요청 번호를 갱신합니다. */
    const invalidateListRequest = useCallback(() => {
        requestIdRef.current++;
    }, []);

    useEffect(() => {
        invalidateListRequest();
        if (canRead) void fetchUsers();
        return invalidateListRequest;
    }, [canRead, fetchUsers, invalidateListRequest]);

    /**
     * 기존 사용자 관리 화면에서 전달된 사용자 자동 선택
     *
     * - 사용자 목록 조회 완료 후 실행
     * - 유효한 사용자 ID인지 확인
     * - 조회된 사용자 목록에 존재하는 경우에만 선택
     * - 동일한 Query Parameter 중복 처리 방지
     * - 미저장 변경사항 보호
     */
    // URL로 지정한 사용자는 목록 조회 후 한 번만 자동 선택한다.
    // 이미 수정한 권한이 있으면 기존 변경 확인 팝업을 그대로 사용한다.
    if (canRead && !loading && !saving) {
        if (requestedUserId === null) {
            if (processedUserId !== null) setProcessedUserId(null);
        } else if (processedUserId !== requestedUserId) {
            const userId = Number(requestedUserId);
            const targetUser = Number.isSafeInteger(userId) && userId > 0
                ? users.find(item => item.user_id === userId)
                : undefined;

            if (targetUser) {
                setProcessedUserId(requestedUserId);
                if (targetUser.user_id !== selectedUserId) {
                    if (isDirty) {
                        setPendingUserId(targetUser.user_id);
                    } else {
                        setPendingUserId(null);
                        setSelectedUserId(targetUser.user_id);
                    }
                }
                setSearchKeyword("");
            }
        }
    }

    /**
     * 선택 사용자 및 조회 권한 변경 처리
     *
     * - 기존 권한 조회 요청 무효화
     * - 이전 사용자 권한 정보 초기화
     * - 선택 사용자 권한 재조회
     * - 관리자 권한 변경 시 재조회
     */
    // 입력 조건 변경 시 다음 화면을 렌더링하기 전에 관련 상태를 동기화한다.
    const roleLookupInputs = [canRead, isAdmin, selectedUserId] as const;
    const [previousRoleLookup, setPreviousRoleLookup] =
        useState<typeof roleLookupInputs | null>(null);
    if (
        previousRoleLookup === null ||
        previousRoleLookup[0] !== canRead ||
        previousRoleLookup[1] !== isAdmin ||
        previousRoleLookup[2] !== selectedUserId
    ) {
        setPreviousRoleLookup(roleLookupInputs);
        setAssignableRoles([]);
        setAssignedRoles([]);
        setOriginalAssignedRoles([]);
        setSelectedAvailableRoleIds([]);
        setSelectedAssignedRoleIds([]);
        setLoadedRoleUserId(null);
        setRoleSearchKeyword("");
        setPendingUserId(null);
        setRolesLoading(canRead && selectedUserId !== null);
    }

    useEffect(() => {

        // 이전 권한 조회 요청 무효화
        roleRequestIdRef.current += 1;

        // 조회 권한 또는 선택 사용자 확인
        if (!canRead || selectedUserId === null) {

            return;

        }

        // 선택 사용자 권한 목록 조회
        void fetchRoles(selectedUserId);

        return () => {
            roleRequestIdRef.current += 1;
        };

    }, [
        canRead,
        isAdmin,
        selectedUserId,
        fetchRoles,
    ]);

    /**
     * 권한 관리 대상 사용자 선택
     *
     * @param targetUser 선택한 사용자
     */
    function handleSelectUser(targetUser: UserRoleUser) {

        requestUserChange(targetUser.user_id);

    }

    /**
     * 신규 부여 또는 임시 해제 취소 가능 여부
     */
    function canMoveToAssigned(role: UserRole) {

        if (!hasLoadedRoles || isProtectedTarget || rolesLoading || saving) {
            return false;
        }

        if (originalRoleIds.has(role.role_id)) {
            return canRemove;
        }

        return (
            canAssign &&
            role.use_yn === "Y" &&
            role.role_code !== "USER" &&
            (role.role_code !== "ADMIN" || isAdmin)
        );
    }

    /**
     * 권한 해제 또는 임시 부여 취소 가능 여부
     */
    function canMoveToAvailable(role: UserRole) {

        if (!hasLoadedRoles || isProtectedTarget || rolesLoading || saving) {
            return false;
        }

        if (!originalRoleIds.has(role.role_id)) {
            return canAssign;
        }

        return (
            canRemove &&
            role.role_code !== "USER" &&
            (
                role.role_code !== "ADMIN" ||
                (isAdmin && selectedUserId !== currentUserId)
            )
        );
    }

    /**
     * 부여 가능 권한 체크박스 선택
     */
    function handleSelectAvailableRole(roleId: number) {

        const role = availableRoles.find(
            (item) => item.role_id === roleId
        );

        if (!role || !canMoveToAssigned(role)) {
            return;
        }

        setSelectedAvailableRoleIds((previous) =>
            previous.includes(roleId)
                ? previous.filter((id) => id !== roleId)
                : [...previous, roleId]
        );
    }

    /**
     * 보유 권한 체크박스 선택
     */
    function handleSelectAssignedRole(roleId: number) {

        const role = visibleAssignedRoles.find(
            (item) => item.role_id === roleId
        );

        if (!role || !canMoveToAvailable(role)) {
            return;
        }

        setSelectedAssignedRoleIds((previous) =>
            previous.includes(roleId)
                ? previous.filter((id) => id !== roleId)
                : [...previous, roleId]
        );
    }

    /**
     * 선택 권한 임시 부여
     *
     * 실제 DB에는 저장하지 않고
     * 화면의 임시 보유 권한 목록만 변경합니다.
     */
    function handleAssignRoles() {

        const selectedIds = new Set(
            selectedAvailableRoleIds
        );

        const rolesToAssign = availableRoles.filter(
            (role) =>
                selectedIds.has(role.role_id) &&
                canMoveToAssigned(role)
        );

        if (!rolesToAssign.length) {
            return;
        }

        setAssignedRoles((previous) => [
            ...previous,
            ...rolesToAssign.filter(
                (role) => !previous.some(
                    (item) => item.role_id === role.role_id
                )
            ),
        ]);

        setSelectedAvailableRoleIds([]);
    }

    /**
     * 선택 권한 임시 해제
     *
     * 실제 DB에서는 삭제하지 않고
     * 화면의 임시 보유 권한 목록만 변경합니다.
     */
    function handleRemoveRoles() {

        const selectedIds = new Set(
            selectedAssignedRoleIds
        );

        const removableIds = new Set(
            visibleAssignedRoles
                .filter(
                    (role) =>
                        selectedIds.has(role.role_id) &&
                        canMoveToAvailable(role)
                )
                .map((role) => role.role_id)
        );

        if (!removableIds.size) {
            return;
        }

        setAssignedRoles((previous) =>
            previous.filter(
                (role) => !removableIds.has(role.role_id)
            )
        );

        setSelectedAssignedRoleIds([]);
    }

    /**
     * 권한 변경사항 초기화
     *
     * - 최초 조회 또는 마지막 저장 상태로 복구
     * - 체크박스 선택 상태 초기화
     * - DB 변경 없음
     */
    function handleResetRoles() {

        if (
            !hasLoadedRoles ||
            isProtectedTarget ||
            !isDirty ||
            savingRef.current
        ) {
            return;
        }

        setAssignedRoles([...originalAssignedRoles]);
        setSelectedAvailableRoleIds([]);
        setSelectedAssignedRoleIds([]);
    }

    /**
     * 사용자 권한 변경사항 일괄 저장
     *
     * - 권한 변경사항 확인
     * - 부여 및 해제 권한 확인
     * - 중복 저장 요청 방지
     * - 저장 성공 시 원본 권한 갱신
     * - 사용자 목록의 권한 수 갱신
     * - 저장 실패 시 임시 변경사항 유지
     *
     * @returns 저장 성공 여부
     */
    async function handleSaveRoles(): Promise<boolean> {

        // 저장 가능 상태 확인
        if (
            !canRead ||
            !hasLoadedRoles ||
            isProtectedTarget ||
            !isDirty ||
            selectedUserId === null ||
            rolesLoading ||
            savingRef.current
        ) {
            return false;
        }

        // 저장 대상 사용자 및 권한 목록
        const targetUserId = selectedUserId;
        const originalIds = Array.from(originalRoleIds);
        const targetIds = Array.from(assignedRoleIds);
        const savedRoles = [...assignedRoles];

        // 현재 권한 조회 요청 식별자
        const requestId = roleRequestIdRef.current;

        // 신규 부여 권한 확인
        const hasAssignedChanges = targetIds.some(
            (roleId) => !originalRoleIds.has(roleId)
        );

        // 해제 권한 확인
        const hasRemovedChanges = originalIds.some(
            (roleId) => !assignedRoleIds.has(roleId)
        );

        // 권한 부여 권한 확인
        if (hasAssignedChanges && !canAssign) {

            alert("권한 부여 권한이 없습니다.");
            return false;

        }

        // 권한 해제 권한 확인
        if (hasRemovedChanges && !canRemove) {

            alert("권한 해제 권한이 없습니다.");
            return false;

        }

        // 중복 저장 요청 방지
        savingRef.current = true;
        setSaving(true);

        try {

            // 사용자 권한 일괄 저장 API 호출
            await saveUserRolesApi(
                targetUserId,
                originalIds,
                targetIds
            );

            // 저장 도중 조회 대상 또는 권한이 변경된 경우
            // 이전 화면 상태를 덮어쓰지 않음
            if (requestId !== roleRequestIdRef.current) {
                return true;
            }

            // 저장된 권한을 새로운 원본으로 설정
            setOriginalAssignedRoles(savedRoles);
            setAssignedRoles(savedRoles);

            // 체크박스 선택 상태 초기화
            setSelectedAvailableRoleIds([]);
            setSelectedAssignedRoleIds([]);

            // 사용자 목록의 보유 권한 수 갱신
            setUsers((previous) =>
                previous.map((item) =>
                    item.user_id === targetUserId
                        ? {
                            ...item,
                            role_count: savedRoles.length,
                        }
                        : item
                )
            );

            alert("사용자 권한이 저장되었습니다.");

            return true;

        } catch (error) {

            console.error(
                "사용자 권한 저장 오류:",
                error
            );

            if (requestId === roleRequestIdRef.current) {

                alert(
                    error instanceof Error
                        ? error.message
                        : "사용자 권한 저장 중 오류가 발생했습니다."
                );

            }

            // 저장 실패 시 기존 변경사항 유지
            return false;

        } finally {

            savingRef.current = false;
            setSaving(false);

        }
    }

    /**
     * 사용자 변경 취소
     *
     * 현재 사용자 및 임시 권한 변경사항 유지
     */
    function handleCancelUserChange() {

        if (savingRef.current) {
            return;
        }

        setPendingUserId(null);
    }

    /**
     * 변경사항을 저장하지 않고 사용자 변경
     *
     * 기존 임시 권한은 사용자 변경 시
     * 권한 조회 useEffect에서 초기화됩니다.
     */
    function handleDiscardUserChange() {

        if (
            !canRead ||
            savingRef.current ||
            pendingUserId === null
        ) {
            return;
        }

        const targetUserId = pendingUserId;

        // 팝업 닫기
        setPendingUserId(null);

        // 사용자 변경
        setSelectedUserId(targetUserId);
    }

    /**
     * 변경사항 저장 후 사용자 변경
     *
     * - 저장 성공 시에만 사용자 변경
     * - 저장 실패 시 현재 사용자 및 변경사항 유지
     */
    async function handleSaveAndChangeUser(): Promise<void> {

        if (
            !canRead ||
            savingRef.current ||
            pendingUserId === null
        ) {
            return;
        }

        // 변경 대상 사용자 ID 보관
        const targetUserId = pendingUserId;

        // 현재 권한 조회 요청 식별자 보관
        const requestId = roleRequestIdRef.current;

        // 기존 권한 저장 함수 호출
        const success = await handleSaveRoles();

        // 저장 실패 시 팝업 및 변경사항 유지
        if (!success) {
            return;
        }

        // 저장 중 권한 조회 상태가 변경된 경우 이동하지 않음
        if (requestId !== roleRequestIdRef.current) {
            return;
        }

        // 팝업 닫기
        setPendingUserId(null);

        // 저장 성공 후 사용자 변경
        setSelectedUserId(targetUserId);
    }

    return (
        <div className="management-page flex h-full min-h-0 w-full flex-col">

            {/* 페이지 제목 */}
            <PageHeader title="사용자 권한 관리" className="shrink-0" />

            {/* 사용자 권한 관리 영역 */}
            {canRead && (
                <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)] gap-4">

                    {/* 좌측 사용자 목록 패널 */}
                    <UserRoleUserList
                        users={users}
                        loading={loading}
                        searchKeyword={searchKeyword}
                        selectedUserId={selectedUserId}
                        onSearch={setSearchKeyword}
                        onSelect={handleSelectUser}
                    />

                    {/* 우측 사용자 권한 관리 영역 */}
                    <div className="flex min-h-0 min-w-0 flex-col gap-4">

                        {/* 선택 사용자 정보 패널 */}
                        <UserRoleUserInfo user={selectedUser} />

                        {/* 권한 설정 패널 */}
                        <UserRoleTransfer
                            hasSelectedUser={selectedUser !== null}
                            loading={rolesLoading}
                            saving={saving}
                            availableRoles={availableRoles}
                            assignedRoles={visibleAssignedRoles}
                            searchKeyword={roleSearchKeyword}
                            readOnlyTarget={isProtectedTarget}
                            canAssign={canAssign}
                            canRemove={canRemove}
                            isDirty={isDirty}
                            selectedAvailableRoleIds={selectedAvailableRoleIds}
                            selectedAssignedRoleIds={selectedAssignedRoleIds}
                            canMoveToAssigned={canMoveToAssigned}
                            canMoveToAvailable={canMoveToAvailable}
                            onSearch={setRoleSearchKeyword}
                            onSelectAvailable={handleSelectAvailableRole}
                            onSelectAssigned={handleSelectAssignedRole}
                            onAssign={handleAssignRoles}
                            onRemove={handleRemoveRoles}
                            onReset={handleResetRoles}
                            onSave={handleSaveRoles}
                        />

                    </div>

                </div>
            )}

            {/* 미저장 변경사항 확인 팝업 */}
            <UserRoleChangeConfirmModal
                open={canRead && pendingUserId !== null}
                saving={saving}
                onCancel={handleCancelUserChange}
                onDiscard={handleDiscardUserChange}
                onSave={handleSaveAndChangeUser}
            />

        </div>
    );
}

/**
 * 사용자 권한 관리 페이지 진입점
 *
 * Query Parameter를 사용하는 페이지 콘텐츠에
 * Suspense 경계를 적용합니다.
 */
export default function UserRolesPage() {

    return (
        <Suspense fallback={null}>
            <UserRolesPageContent />
        </Suspense>
    );
}
