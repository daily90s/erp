"use client";

import {
    useCommonCodes,
} from "@/features/common-codes/CommonCodeProvider";

import Button from "@/components/common/Button";
import LoadingState from "@/components/common/LoadingState";
import EmptyState from "@/components/common/EmptyState";
import StatusBadge from "@/components/common/StatusBadge";

import {
    useEffect,
    useState,
} from "react";

import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";

import { useAuth } from "@/components/providers/AuthProvider";
import { useEvent } from "@/components/providers/EventProvider";

import { ERP_EVENT_TYPES } from "@/lib/events/types";

import { useWorkspace } from "@/features/workspace/context";
import { hasWorkspacePage } from "@/features/workspace/registry";
import {
    useWorkspaceTabActive,
} from "@/features/workspace/hooks/useWorkspaceTabActive";

import {
    getSchedulesApi,
} from "@/features/schedules/api";

import {
    type ScheduleListItem,
} from "@/features/schedules/types";

import {
    CALENDAR_SETTINGS,
    SCHEDULE_MENU_CODE,
    SCHEDULE_PERMISSION_CODES,
} from "@/features/schedules/schedule-policy";

import {
    getKoreanDateKey,
} from "@/features/schedules/calendar-utils";


/** 로그인 사용자 정보 타입을 기존 인증 Context에서 재사용한다. */
type DashboardAuthUser = NonNullable<
    ReturnType<typeof useAuth>["user"]
>;

/** 홈 일정 요약 패널 입력값 */
interface TodaySchedulePanelProps {
    user: DashboardAuthUser;
}

/** 조회한 사용자, 기준일, 일정 결과를 함께 보관하여 이전 사용자 데이터 노출을 방지한다. */
interface TodayScheduleResult {
    user: DashboardAuthUser;
    dateKey: string;
    schedules?: ScheduleListItem[];
    error?: string;
}

/** 전체 일정 화면의 기존 워크스페이스 경로 */
const SCHEDULE_PATH = "/schedules";

/** 오늘과 내일부터 7일간의 일정을 한 요청으로 조회한다. */
const UPCOMING_DAYS = 7;
const PREVIEW_LIMIT = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 다가오는 일정의 요일 표시 형식 (한국 표준시) */
const WEEKDAY_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
    timeZone: CALENDAR_SETTINGS.TIME_ZONE,
    weekday: "short",
});

/** 일정 시간 표시 형식 (한국 표준시, 24시간제) */
const TIME_FORMATTER = new Intl.DateTimeFormat(
    "en-GB",
    {
        timeZone: CALENDAR_SETTINGS.TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    },
);

/**
 * 한국 표준시 기준 오늘 하루의 조회 범위
 *
 * 종료 시각은 다음 날 00:00으로 설정한다.
 */
function getTodayRange(dateKey: string) {
    const start = new Date(dateKey + "T00:00:00+09:00");
    const end = new Date(start.getTime() + DAY_MS);

    return { start, end };
}

/**
 * 오늘 일정에 표시할 시간
 *
 * 여러 날에 걸친 일정은 오늘과 겹치는 시간만 표현한다.
 */
function getTodayTimeLabel(
    schedule: ScheduleListItem,
    dateKey: string,
): string {
    if (schedule.is_all_day) {
        return "종일";
    }

    const { start, end } = getTodayRange(dateKey);
    const scheduleStart = new Date(schedule.start_dt);
    const scheduleEnd = new Date(schedule.end_dt);

    if (scheduleStart <= start && scheduleEnd >= end) {
        return "종일 진행";
    }

    if (scheduleStart < start) {
        return "~ " + TIME_FORMATTER.format(scheduleEnd);
    }

    if (scheduleEnd >= end) {
        return TIME_FORMATTER.format(scheduleStart) + " ~";
    }

    return TIME_FORMATTER.format(scheduleStart) +
        " ~ " + TIME_FORMATTER.format(scheduleEnd);
}

/**
 * 종일 일정을 위에 표시하고 나머지는 시작 시간순으로 정렬
 */
function sortTodaySchedules(
    schedules: ScheduleListItem[],
): ScheduleListItem[] {
    return [...schedules].sort((first, second) =>
        Number(second.is_all_day) - Number(first.is_all_day) ||
        first.start_dt.localeCompare(second.start_dt) ||
        first.schedule_id - second.schedule_id ||
        (first.original_start_dt ?? "").localeCompare(
            second.original_start_dt ?? "",
        ),
    );
}

/**
 * 오늘 및 다가오는 일정 미리보기 분리
 *
 * - 오늘 날짜와 겹치는 일정은 오늘 목록에만 포함한다.
 * - 내일 00시부터 7일간 시작되는 일정은 다가오는 목록에 포함한다.
 * - 각 목록에서 최대 3개만 표시한다.
 * - 다일 일정은 두 목록에 중복 표시하지 않고 반복 회차는 별도 일정으로 취급한다.
 */
function splitDashboardSchedules(
    schedules: ScheduleListItem[],
    dateKey: string,
) {
    const { start, end } = getTodayRange(dateKey);
    const upcomingEnd = end.getTime() + UPCOMING_DAYS * DAY_MS;

    const today = sortTodaySchedules(
        schedules.filter(schedule =>
            new Date(schedule.start_dt).getTime() < end.getTime() &&
            new Date(schedule.end_dt).getTime() > start.getTime(),
        ),
    ).slice(0, PREVIEW_LIMIT);

    // 다가오는 일정은 전체 기간에 걸쳐 가장 가까운 시작 시각부터 정렬한다.
    const upcoming = schedules.filter(schedule => {
        const startMs = new Date(schedule.start_dt).getTime();

        return startMs >= end.getTime() && startMs < upcomingEnd;
    }).sort((first, second) =>
        new Date(first.start_dt).getTime() - new Date(second.start_dt).getTime() ||
        Number(second.is_all_day) - Number(first.is_all_day) ||
        first.schedule_id - second.schedule_id ||
        (first.original_start_dt ?? "").localeCompare(second.original_start_dt ?? ""),
    ).slice(0, PREVIEW_LIMIT);

    return { today, upcoming };
}

/**
 * 다가오는 일정에 표시할 월·일 및 요일
 */
function getUpcomingDateLabel(schedule: ScheduleListItem): string {
    const date = new Date(schedule.start_dt);
    const dateKey = getKoreanDateKey(date);

    return dateKey.slice(5).replace("-", ".") + " " + WEEKDAY_FORMATTER.format(date);
}

/** 일정 목록 공통 표시 컴포넌트 입력값 */
interface SchedulePreviewListProps {
    schedules: ScheduleListItem[] | undefined;
    dateKey: string;
    upcoming?: boolean;
    error?: string;
    onRetry?: () => void;
}

/**
 * 오늘 또는 다가오는 일정 목록 표시
 *
 * 오류, 조회 중, 일정 없음 상태를 각각 표시한다.
 * 기존 일정 구분과 반복 회차 식별값을 재사용한다.
 */
function SchedulePreviewList({
    schedules,
    dateKey,
    upcoming = false,
    error,
    onRetry,
}: SchedulePreviewListProps) {
    // 공통코드에 등록된 화면 표시 명칭 조회
    const { label } = useCommonCodes();
    if (error) {
        return (
            <div className="today-schedule-error">
                <p role="alert">{error}</p>
                {onRetry && (
                    <Button
                        type="button"
                        variant="secondary" size="sm" className="today-schedule-retry"
                        onClick={onRetry}
                    >
                        다시 시도
                    </Button>
                )}
            </div>
        );
    }

    // 아직 서버 응답을 받지 않은 상태
    if (!schedules) {
        return (
            <LoadingState message="일정을 불러오는 중입니다." />
        );
    }

    // 해당 기간에 표시할 일정이 없는 상태
    if (schedules.length === 0) {
        return (
            <EmptyState message={upcoming ? "다가오는 일정이 없습니다." : "오늘 등록된 일정이 없습니다."} />
        );
    }

    return (
        <ul className="today-schedule-list">
            {schedules.map(schedule => (
                <li
                    key={schedule.schedule_id + "|" +
                        (schedule.original_start_dt ?? schedule.start_dt)}
                    className={
                        "today-schedule-item" +
                        (upcoming ? " upcoming-schedule-item" : "")
                    }
                >
                    {/* 다가오는 일정에만 시작 날짜와 요일을 표시한다. */}
                    {upcoming && (
                        <span className="upcoming-schedule-date">
                            {getUpcomingDateLabel(schedule)}
                        </span>
                    )}

                    {/* 오늘 일정은 시간 범위, 다가오는 일정은 시작 시각을 표시한다. */}
                    <span className="today-schedule-time">
                        {upcoming
                            ? schedule.is_all_day
                                ? "종일"
                                : TIME_FORMATTER.format(new Date(schedule.start_dt))
                            : getTodayTimeLabel(schedule, dateKey)}
                    </span>

                    {/* 일정명과 일정 구분 */}
                    <span className="today-schedule-title" title={schedule.schedule_title}>
                        {schedule.schedule_title}
                    </span>
                    <StatusBadge
                        tone="neutral"
                        className={
                            "today-schedule-type today-schedule-type-" +
                            schedule.schedule_type.toLowerCase()
                        }
                    >
                        {label("SCHEDULE_TYPE", schedule.schedule_type)}
                    </StatusBadge>
                </li>
            ))}
        </ul>
    );
}

/**
 * 홈 화면 일정 요약
 *
 * 기존 일정 목록 API의 조회 권한과 반복 일정 계산을 재사용한다.
 * 오늘 및 다가오는 일정을 동일한 API 응답으로 구성한다.
 */
export default function TodaySchedulePanel({
    user,
}: TodaySchedulePanelProps) {
    const router = useRouter();
    const { openTab } = useWorkspace();
    const { hasMenu, hasPermission } = useAuth();
    const { subscribe, connectionVersion } = useEvent();
    const isActive = useWorkspaceTabActive();

    // 한국 표준시 기준 조회일 및 마지막 응답 상태
    const [dateKey, setDateKey] = useState(
        () => getKoreanDateKey(new Date()),
    );
    const [result, setResult] = useState<TodayScheduleResult | null>(null);
    const [refreshVersion, setRefreshVersion] = useState(0);

    // 메뉴 접근 권한 및 일정 상세 권한을 모두 확인한다.
    const canRead = hasMenu(SCHEDULE_MENU_CODE) &&
        hasPermission(SCHEDULE_PERMISSION_CODES.ACCESS);

    // 현재 사용자와 조회일이 일치하는 응답만 화면에 사용한다.
    const currentResult =
        result?.user === user && result.dateKey === dateKey
            ? result
            : undefined;

    // 자정 이후 날짜 변경만 갱신하며, 별도의 주기적 일정 API 호출은 하지 않는다.
    useEffect(() => {
        const timer = window.setInterval(() => {
            setDateKey(getKoreanDateKey(new Date()));
        }, 30000);

        return () => window.clearInterval(timer);
    }, []);

    /**
     * 홈 화면이 활성화됐을 때만 실시간 일정 변경 구독
     */
    useEffect(() => {
        if (!isActive || !canRead) {
            return;
        }

        return subscribe(
            ERP_EVENT_TYPES.SCHEDULE_CHANGED,
            () => {
                setRefreshVersion(previous => previous + 1);
            },
        );
    }, [isActive, canRead, subscribe]);

    /**
     * 조회일, 권한, 탭 활성화 및 SSE 재연결에 따른 일정 조회
     */
    useEffect(() => {
        if (!isActive || !canRead) {
            return;
        }

        const controller = new AbortController();
        const { start, end } = getTodayRange(dateKey);

        getSchedulesApi(
            {
                start_dt: start.toISOString(),
                // 오늘을 포함해 총 8일을 조회한다. 종료 시각은 제외한다.
                end_dt: new Date(end.getTime() + UPCOMING_DAYS * DAY_MS).toISOString(),
            },
            controller.signal,
        )
            .then(data => {
                if (!controller.signal.aborted) {
                    setResult({
                        user,
                        dateKey,
                        schedules: data.schedules,
                    });
                }
            })
            .catch(error => {
                if (!controller.signal.aborted) {
                    setResult({
                        user,
                        dateKey,
                        error: error instanceof Error
                            ? error.message
                            : "일정 조회에 실패했습니다.",
                    });
                }
            });

        return () => {
            controller.abort();
        };
    }, [
        user,
        dateKey,
        canRead,
        isActive,
        connectionVersion,
        refreshVersion,
    ]);

    /** 기존 워크스페이스의 일정 관리 탭으로 이동한다. */
    function handleOpenSchedules() {
        if (!canRead) {
            return;
        }

        if (hasWorkspacePage(SCHEDULE_PATH)) {
            openTab({
                pathname: SCHEDULE_PATH,
            });
        } else {
            router.push(SCHEDULE_PATH);
        }
    }

    // 일정 조회 권한이 없는 사용자는 영역 자체를 표시하지 않는다.
    if (!canRead) {
        return null;
    }

    // 동일한 서버 응답을 두 목록으로 분류하여 추가 API 호출을 방지한다.
    const previews = currentResult?.schedules
        ? splitDashboardSchedules(currentResult.schedules, dateKey)
        : undefined;

    /** 조회 실패 시 두 목록을 함께 다시 조회한다. */
    function handleRetry() {
        setResult(null);
        setRefreshVersion(previous => previous + 1);
    }

    return (
        <div className="dashboard-schedule-stack">
            {/* 오늘의 일정: 기존 전체 일정 링크 및 최대 3개 일정 표시 */}
            <section className="panel today-schedule-panel">
                <header className="today-schedule-header">
                    <h2>오늘의 일정</h2>

                    <button
                        type="button"
                        className="today-schedule-link"
                        onClick={handleOpenSchedules}
                    >
                        전체 일정
                        <ChevronRight size={16} />
                    </button>
                </header>

                <SchedulePreviewList
                    schedules={previews?.today}
                    dateKey={dateKey}
                    error={currentResult?.error}
                    onRetry={handleRetry}
                />
            </section>

            {/* 다가오는 일정: 내일부터 7일 안에 시작하는 일정 최대 3개 */}
            <section className="panel today-schedule-panel">
                <header className="today-schedule-header">
                    <h2>다가오는 일정</h2>
                    <span className="upcoming-schedule-range">
                        향후 {UPCOMING_DAYS}일
                    </span>
                </header>

                <SchedulePreviewList
                    schedules={previews?.upcoming}
                    dateKey={dateKey}
                    upcoming
                    error={currentResult?.error ? "일정을 확인할 수 없습니다." : undefined}
                />
            </section>
        </div>
    );
}
