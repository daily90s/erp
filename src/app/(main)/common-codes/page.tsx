"use client";

import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import {
    useAuth,
} from "@/components/providers/AuthProvider";

import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import PageHeader from "@/components/common/PageHeader";
import Modal from "@/components/common/Modal";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import {
    useWorkspaceTabActive,
} from "@/features/workspace/hooks/useWorkspaceTabActive";

import {
    useWorkspaceTabStatus,
} from "@/features/workspace/hooks/useWorkspaceTabStatus";

import {
    useCommonCodes,
} from "@/features/common-codes/CommonCodeProvider";

import {
    COMMON_CODE_PERMISSIONS as P,
} from "@/features/common-codes/policy";

import {
    getCodeManagementApi,
    saveCodeGroupApi,
    saveCommonCodeApi,
    deleteCodeApi,
} from "@/features/common-codes/api";

import type {
    CodeInput,
    CommonCodeGroup,
    GroupInput,
} from "@/features/common-codes/types";

import CodeGroupList from "@/features/common-codes/components/CodeGroupList";
import CodeGroupForm from "@/features/common-codes/components/CodeGroupForm";
import CommonCodeForm from "@/features/common-codes/components/CommonCodeForm";
import CommonCodeTable from "@/features/common-codes/components/CommonCodeTable";

/**
 * 공통코드 등록 및 수정 모달 상태
 *
 * - 그룹 및 상세코드 입력값 구분
 * - id가 없는 경우 신규 등록
 * - initial은 미저장 변경 사항 비교에 사용
 */
type Editor =
    | {
        kind: "groups";
        id?: number;
        protectedGroup: boolean;
        value: GroupInput;
        initial: string;
    }
    | {
        kind: "codes";
        id?: number;
        protectedGroup: boolean;
        value: CodeInput;
        initial: string;
    };

/**
 * 공통코드 관리 화면.
 *
 * - 코드 그룹 및 상세코드 조회, 등록, 수정, 삭제
 * - 내장 그룹 및 상세코드에 대한 변경 제한 적용
 * - 사용자별 상세 권한에 따른 화면 기능 표시
 * - 업무 탭 상태와 모달 및 미저장 변경 상태 연동
 *
 * 실제 등록, 수정, 삭제 권한과 공통코드 보호 정책은
 * 서버 API와 서비스 계층에서 다시 검증합니다.
 */
export default function CommonCodesPage() {
    // 현재 로그인 사용자 및 권한 조회 상태
    const { user, hasPermission, loading: authLoading } = useAuth();

    // 업무 탭 활성 상태 및 공통코드 전역 갱신 기능
    const active = useWorkspaceTabActive();
    const { refresh: refreshCatalog } = useCommonCodes();
    // 시스템 관리 영역 접근 및 상세 기능 권한 확인
    const canRead =
        !!user?.canAccessSystemManagement &&
        hasPermission(P.READ);
    const canCreate = canRead && hasPermission(P.CREATE);
    const canUpdate = canRead && hasPermission(P.UPDATE);
    const canDelete = canRead && hasPermission(P.DELETE);
    // 관리 대상 코드 그룹 및 상세코드 목록
    const [groups, setGroups] = useState<CommonCodeGroup[]>([]);

    // 선택 그룹 식별값 및 검색어
    const [selectedId, setSelectedId] = useState<number>();
    const [search, setSearch] = useState("");

    // 목록 조회 및 오류 상태
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // 그룹 또는 상세코드 편집 모달 및 수정 취소 확인 상태
    const [editor, setEditor] = useState<Editor | null>(null);
    const [discard, setDiscard] = useState(false);
    // 삭제 확인 대상 정보
    const [deletion, setDeletion] = useState<{
        kind: "groups" | "codes";
        id: number;
        label: string;
    } | null>(null);

    // 저장 진행 상태 및 중복 저장 방지
    const [saving, setSaving] = useState(false);
    const busy = useRef(false);

    // 진행 중인 이전 조회 요청 취소
    const pending = useRef<AbortController | null>(null);
    // 편집 초기값과 현재 입력값 비교 및 업무 탭에 상태 전달
    const dirty =
        editor !== null &&
        editor.initial !== JSON.stringify(editor.value);

    useWorkspaceTabStatus({
        isDirty: dirty,
        isSaving: saving,
    });

    /**
     * 이전 조회 요청을 취소하고 최신 공통코드 관리 목록을 조회합니다.
     *
     * - 이전 요청의 응답 반영 방지
     * - 서버 응답 완료 후 화면 상태 갱신
     * - 기존 선택 그룹 유지
     * - 조회 오류 및 로딩 상태 처리
     */
    const load = useCallback(() => {

        pending.current?.abort();

        const controller = new AbortController();
        pending.current = controller;

        return getCodeManagementApi(controller.signal)
            .then((result) => {

                if (controller.signal.aborted) {
                    return;
                }

                setGroups(result);

                setSelectedId((id) =>
                    result.some((group) => group.code_group_id === id)
                        ? id
                        : result[0]?.code_group_id
                );

                setError("");
            })
            .catch((reason) => {

                if (!controller.signal.aborted) {
                    setError(
                        reason instanceof Error
                            ? reason.message
                            : "조회 실패"
                    );
                }
            })
            .finally(() => {

                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });

    }, []);
    /**
     * 공통코드 관리 목록 최초 조회
     *
     * 조회 권한이 있는 경우에만 요청하며,
     * 화면 해제 또는 권한 변경 시 이전 요청을 취소합니다.
     */
    useEffect(() => {

        if (canRead) {
            void load();
        }

        return () => pending.current?.abort();

    }, [canRead, load]);

    // 선택된 코드 그룹 및 검색 조건에 해당하는 그룹 목록
    const group = groups.find(
        item => item.code_group_id === selectedId
    );

    const visibleGroups = groups.filter(item =>
        (item.group_code + " " + item.group_name)
            .toLowerCase()
            .includes(search.toLowerCase())
    );

    /**
     * 입력 초기값을 저장하여 수정 여부 판단 및 취소 확인에 사용한다.
     */
    function openGroup(
        existing?: CommonCodeGroup
    ) {

        // 등록 및 수정 상황에 따른 그룹 입력값 구성
        const value: GroupInput = existing
            ? {
                group_code: existing.group_code,
                group_name: existing.group_name,
                use_yn: existing.use_yn === "Y" ? "Y" : "N",
                remark: existing.remark ?? null,
            }
            : {
                group_code: "",
                group_name: "",
                use_yn: "Y",
                remark: null,
            };

        // 편집 초기값 및 업무 연동 보호 상태 저장
        setEditor({
            kind: "groups",
            id: existing?.code_group_id,
            protectedGroup: existing?.protected ?? false,
            value,
            initial: JSON.stringify(value),
        });

        setError("");
    }

    /**
     * 편집 모달 닫기
     *
     * 저장 중에는 종료를 차단하고,
     * 미저장 변경 사항이 있으면 취소 확인 창을 표시합니다.
     */
    function closeEditor() {
        if (saving) {
            return;
        }

        if (dirty) {
            setDiscard(true);
        } else {
            setEditor(null);
        }
    }

    /**
     * 서버 저장 성공 후 관리 목록과 일반 화면의 공통 표시명 카탈로그를 함께 갱신한다.
     */
    async function mutate(
        action: () => Promise<unknown>
    ) {

        // 중복 저장 요청 방지
        if (busy.current) {
            return;
        }
        busy.current = true;
        setSaving(true);
        setError("");
        try {
            // 등록, 수정 또는 삭제 API 실행
            await action();

            // 성공 시 편집 및 삭제 확인 모달 종료
            setEditor(null);
            setDeletion(null);
            // 관리 목록 및 업무 화면의 공통코드 상태 동시 갱신
            await Promise.all([
                load(),
                refreshCatalog(),
            ]);
        } catch (reason) {
            setError(
                reason instanceof Error
                    ? reason.message
                    : "공통코드 처리 실패"
            );
        } finally {
            busy.current = false;
            setSaving(false);
        }
    }

    // 사용자 권한 확인 중
    if (authLoading) {
        return <div className="p-6">권한을 확인하고 있습니다.</div>;
    }

    // 공통코드 관리 조회 권한이 없는 경우
    if (!canRead) {
        return <div className="p-6">공통코드 조회 권한이 없습니다.</div>;
    }

    return (
        <div className="p-6 space-y-4">

            {/* 화면 제목 및 수동 새로고침 */}
            <PageHeader
                title="공통코드 관리"
                actions={
                    <Button
                        variant="secondary"
                        disabled={saving || !!editor}
                        onClick={() => {
                            setLoading(true);
                            void load();
                        }}
                    >
                        새로고침
                    </Button>
                }
            />

            {/* 조회 오류 표시 (편집 및 삭제 오류는 해당 모달에서 표시) */}
            {error && !editor && !deletion && (
                <p role="alert" className="text-red-600">
                    {error}
                </p>
            )}

            {/* 코드 그룹 및 상세코드 관리 영역 */}
            <div className="grid grid-cols-[minmax(220px,1fr)_minmax(0,3fr)] gap-4">

                {/* 좌측 코드 그룹 선택 영역 */}
                <section className="rounded border border-slate-200 bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between">
                        <h2 className="font-semibold">코드 그룹</h2>

                        {canCreate && (
                            <Button
                                size="sm"
                                disabled={saving}
                                onClick={() => openGroup()}
                            >
                                등록
                            </Button>
                        )}
                    </div>

                    {/* 코드 그룹 검색 */}
                    <Input
                        placeholder="그룹명 또는 코드 검색"
                        aria-label="코드 그룹 검색"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                    />

                    {loading
                        ? <p>조회 중...</p>
                        : (
                            <CodeGroupList
                                groups={visibleGroups}
                                selectedId={selectedId}
                                onSelect={setSelectedId}
                            />
                        )}
                </section>

                {/* 우측 선택 그룹의 상세코드 목록 */}
                <section className="rounded border border-slate-200 bg-white p-4 space-y-3 overflow-x-auto">
                    {group ? (
                        <>
                            <div className="flex flex-wrap justify-between items-center gap-2">

                                {/* 선택된 그룹 정보 */}
                                <div>
                                    <h2 className="font-semibold">{group.group_name}</h2>
                                    <p className="text-sm text-slate-500">{group.group_code} · {group.protected ? "보호 그룹" : group.use_yn === "Y" ? "사용" : "미사용"}</p>
                                </div>

                                {/* 관리 권한 및 보호 정책에 따른 버튼 표시 */}
                                <div className="flex gap-2">
                                    {canUpdate && (
                                        <Button
                                            variant="edit"
                                            disabled={saving}
                                            onClick={() => openGroup(group)}
                                        >
                                            그룹 수정
                                        </Button>
                                    )}

                                    {/* 상세코드가 없는 사용자 정의 그룹만 삭제 가능 */}
                                    {canDelete && !group.protected && !group.codes.length && (
                                        <Button
                                            variant="danger"
                                            disabled={saving}
                                            onClick={() => setDeletion({
                                                kind: "groups",
                                                id: group.code_group_id,
                                                label: group.group_name,
                                            })}
                                        >
                                            그룹 삭제
                                        </Button>
                                    )}

                                    {/* 활성 사용자 정의 그룹에만 상세코드 등록 가능 */}
                                    {canCreate && !group.protected && group.use_yn === "Y" && (
                                        <Button
                                            disabled={saving}
                                            onClick={() => {

                                                // 신규 상세코드 입력 및 정렬 순서 초기값 구성
                                                const value: CodeInput = {
                                                    code_group_id: group.code_group_id,
                                                    code: "",
                                                    code_name: "",
                                                    sort_order: Math.min(
                                                        2147483647,
                                                        Math.max(0, ...group.codes.map(code => code.sort_order)) + 10
                                                    ),
                                                    use_yn: "Y",
                                                    remark: null,
                                                };

                                                setEditor({
                                                    kind: "codes",
                                                    protectedGroup: false,
                                                    value,
                                                    initial: JSON.stringify(value),
                                                });

                                                setError("");
                                            }}
                                        >
                                            코드 등록
                                        </Button>
                                    )}
                                </div>
                            </div>

                            {/* 상세코드 목록 및 수정, 삭제 이벤트 */}
                            <CommonCodeTable
                                group={group}
                                canUpdate={canUpdate}
                                canDelete={canDelete}
                                disabled={saving}
                                onEdit={code => {

                                    // 기존 상세코드의 편집 초기값 구성
                                    const value: CodeInput = {
                                        code_group_id: group.code_group_id,
                                        code: code.code,
                                        code_name: code.code_name,
                                        sort_order: code.sort_order,
                                        use_yn: code.use_yn === "Y" ? "Y" : "N",
                                        remark: code.remark ?? null,
                                    };

                                    setEditor({
                                        kind: "codes",
                                        id: code.code_id,
                                        protectedGroup: group.protected,
                                        value,
                                        initial: JSON.stringify(value),
                                    });

                                    setError("");
                                }}
                                onDelete={code => {
                                    setDeletion({
                                        kind: "codes",
                                        id: code.code_id,
                                        label: code.code_name,
                                    });

                                    setError("");
                                }}
                            />
                        </>
                    ) : (
                        <p className="text-slate-500">
                            코드 그룹을 선택해 주세요.
                        </p>
                    )}
                </section>
            </div>

            {/* 코드 그룹 및 상세코드 등록, 수정 모달 */}
            {editor && (
                <Modal
                    open
                    active={active && !discard}
                    scope="workspace"
                    busy={saving}
                    title={
                        (editor.kind === "groups" ? "코드 그룹" : "상세코드") +
                        (editor.id === undefined ? " 등록" : " 수정")
                    }
                    onClose={closeEditor}
                    footer={
                        <>
                            <Button
                                variant="secondary"
                                disabled={saving}
                                onClick={closeEditor}
                            >
                                취소
                            </Button>

                            {/* 등록 및 수정 권한을 확인한 뒤 저장 */}
                            <Button
                                loading={saving}
                                disabled={editor.id === undefined ? !canCreate : !canUpdate}
                                onClick={() => void mutate(() =>
                                    editor.kind === "groups"
                                        ? saveCodeGroupApi(editor.value, editor.id)
                                        : saveCommonCodeApi(editor.value, editor.id)
                                )}
                            >
                                저장
                            </Button>
                        </>
                    }
                >
                    {error && (
                        <p role="alert" className="text-red-600">
                            {error}
                        </p>
                    )}

                    {/* 편집 대상에 따라 입력 폼 분리 */}
                    {editor.kind === "groups" ? (
                        <CodeGroupForm
                            value={editor.value}
                            onChange={value => setEditor({ ...editor, value })}
                            existing={editor.id !== undefined}
                            protectedGroup={editor.protectedGroup}
                            disabled={saving}
                        />
                    ) : (
                        <CommonCodeForm
                            value={editor.value}
                            onChange={value => setEditor({ ...editor, value })}
                            existing={editor.id !== undefined}
                            protectedGroup={editor.protectedGroup}
                            disabled={saving}
                        />
                    )}
                </Modal>
            )}

            {/* 미저장 변경 사항 취소 확인 */}
            <ConfirmDialog
                open={discard}
                active={active}
                scope="workspace"
                title="수정 취소"
                message="저장되지 않은 변경 내용을 취소하시겠습니까?"
                onCancel={() => setDiscard(false)}
                onConfirm={() => {
                    setDiscard(false);
                    setEditor(null);
                    setError("");
                }}
            />

            {/* 그룹 또는 상세코드 삭제 확인 */}
            <ConfirmDialog
                open={deletion !== null}
                active={active}
                scope="workspace"
                loading={saving}
                title="삭제 확인"
                message={
                    <>
                        <p>{deletion?.label} 데이터를 삭제하시겠습니까?</p>
                        {error && (
                            <p role="alert" className="text-red-600">
                                {error}
                            </p>
                        )}
                    </>
                }
                danger
                onCancel={() => {
                    setDeletion(null);
                    setError("");
                }}
                onConfirm={() =>
                    deletion && canDelete
                        ? mutate(() => deleteCodeApi(deletion.kind, deletion.id))
                        : undefined
                }
            />

        </div>
    );
}
