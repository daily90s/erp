"use client";

import {
    useAuth,
} from "@/components/providers/AuthProvider";

import Button from "@/components/common/Button";
import PageHeader from "@/components/common/PageHeader";
import LoadingState from "@/components/common/LoadingState";

import {
    useWorkspaceTabActive,
} from "@/features/workspace/hooks/useWorkspaceTabActive";

import {
    LOG_MENU_CODE,
    LOG_PERMISSION_CODES,
} from "@/features/logging/policy";

import type {
    LogItem,
} from "@/features/logging/types";

import {
    useLogViewer,
    createDefaultLogFilters,
} from "@/features/logging/hooks/useLogViewer";

import {
    formatLogTimestamp,
} from "@/features/logging/view-utils";

import LogSearch from "@/features/logging/components/LogSearch";
import LogTable from "@/features/logging/components/LogTable";
import LogDetail from "@/features/logging/components/LogDetail";

import "@/styles/logging.css";

/**
 * 시스템 로그 관리 페이지
 *
 * 메뉴 및 상세 기능 권한과 시스템 관리 권한을 모두 확인합니다.
 * 권한이 회수되거나 사용자가 변경되면 조회 화면을 해제하여
 * 이전 사용자에게 허용됐던 로그 기록이 다시 표시되지 않도록 합니다.
 *
 * 최종 파일 접근 권한은 서버 API에서 별도로 검사합니다.
 */
export default function LogsPage() {
    const {
        user,
        loading,
        hasMenu,
        hasPermission,
    } = useAuth();

    if (loading) {
        return (
            <LoadingState message="권한을 확인하고 있습니다." />
        );
    }

    if (
        !user?.canAccessSystemManagement ||
        !hasMenu(LOG_MENU_CODE) ||
        !hasPermission(LOG_PERMISSION_CODES.READ)
    ) {
        return (
            <div
                className="message-box message-warning"
                role="status"
            >
                로그 조회 권한이 없습니다.
            </div>
        );
    }

    return (
        <LogManagement key={user.userId} />
    );
}

/**
 * 인증된 사용자에게만 로그 관리 화면을 렌더링합니다.
 *
 * 별도의 자동 조회를 수행하지 않으며, 명시적인 검색,
 * 새로고침 및 커서 이동 시에만 새 요청을 생성합니다.
 */
function LogManagement() {
    const active = useWorkspaceTabActive();

    const viewer = useLogViewer(active);

    /**
     * 선택 로그와 동일한 날짜의 요청 ID 추적
     *
     * 로그 레벨, 분류 및 프로세스 필터를 초기화하여
     * API, Service, SQL 및 오류 기록을 함께 조회합니다.
     */
    function searchRequest(item: LogItem): void {
        if (!item.requestId) {
            return;
        }

        viewer.search({
            ...createDefaultLogFilters(),
            date: formatLogTimestamp(item.timestamp).slice(0, 10),
            requestId: item.requestId,
        });
    }

    return (
        <div className="management-page log-viewer">
            <PageHeader
                title="로그 관리"
                actions={(
                    <Button
                        variant="secondary"
                        disabled={viewer.loading}
                        title="마지막 조회 조건으로 다시 조회"
                        onClick={viewer.refresh}
                    >
                        새로고침
                    </Button>
                )}
            />

            <LogSearch
                value={viewer.draft}
                loading={viewer.loading}
                onChange={viewer.setDraft}
                onSearch={viewer.search}
                onReset={viewer.reset}
            />

            <div className="log-viewer-grid">
                <LogTable
                    data={viewer.data}
                    selectedId={viewer.selected?.id ?? null}
                    loading={viewer.loading}
                    error={viewer.error}
                    page={viewer.page}
                    canPrevious={viewer.canPrevious}
                    canNext={viewer.canNext}
                    onSelect={viewer.setSelectedId}
                    onPrevious={viewer.previous}
                    onNext={viewer.next}
                    onRetry={viewer.retry}
                />

                <LogDetail
                    item={viewer.selected}
                    onSearchRequest={searchRequest}
                />
            </div>
        </div>
    );
}
