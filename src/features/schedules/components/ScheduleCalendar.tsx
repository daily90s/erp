"use client";

import {
    useCallback,
    useMemo,
    useRef,
    useState
} from "react";

import FullCalendar from "@fullcalendar/react";

import type {
    CalendarRef,
    DateClickInfo,
    DateSelectInfo,
    DatesSetInfo,
    EventClickInfo
} from "@fullcalendar/react";

import dayGridPlugin from "@fullcalendar/react/daygrid";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import classicThemePlugin from "@fullcalendar/react/themes/classic";
import koLocale from "@fullcalendar/react/locales/ko";

import ScheduleToolbar from "./ScheduleToolbar";

import type { Holiday } from "@/features/holidays/types";

import {
    CALENDAR_SETTINGS,
    DEFAULT_CALENDAR_VIEW
} from "@/features/schedules/schedule-policy";

import type {
    CalendarView,
    ScheduleQuery,
    ScheduleSelection
} from "@/features/schedules/types";

import {
    type ScheduleCalendarItem,
    getKoreanDateKey,
    toCalendarEvent,
    createScheduleSelection,
    createDefaultScheduleSelection
} from "@/features/schedules/calendar-utils";

import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import "@fullcalendar/react/themes/classic/palette.css";

// FullCalendar 기본 테마 뒤에 ERP 일정 관리 통합 스타일을 적용한다.
import "@/styles/schedules.css";

/**
 * ERP 캘린더 보기 방식과 FullCalendar 보기 방식 매핑
 */
const CALENDAR_VIEWS: Record<CalendarView, string> = {
    day: "timeGridDay",
    week: "timeGridWeek",
    month: "dayGridMonth"
};

const CALENDAR_PLUGINS = [
    classicThemePlugin,
    dayGridPlugin,
    timeGridPlugin,
    interactionPlugin
];

interface ScheduleCalendarProps {
    schedules: readonly ScheduleCalendarItem[];
    holidays?: readonly Holiday[];
    canCreate: boolean;

    onCreate: (selection: ScheduleSelection) => void;
    onEventClick: (scheduleId: number, originalStartDt?: string) => void;
    onRangeChange?: (query: ScheduleQuery) => void;
}

/**
 * 일정 관리 캘린더
 *
 * - 일간 / 주간 / 월간 보기
 * - 날짜 및 조회 기간 이동
 * - 일정 등록 영역 선택
 * - 기존 일정 상세 조회
 * - 일정 색상 표시
 * - 공휴일 및 대체공휴일 표시
 *
 * 실제 일정 조회 및 저장은 상위 컴포넌트에서 처리한다.
 */
export default function ScheduleCalendar({
                                             schedules,
                                             holidays = [],
                                             canCreate,
                                             onCreate,
                                             onEventClick,
                                             onRangeChange
                                         }: ScheduleCalendarProps) {
    const calendarRef = useRef<CalendarRef>(null);

    const [view, setView] = useState<CalendarView>(
        DEFAULT_CALENDAR_VIEW
    );

    const [title, setTitle] = useState("");

    /**
     * 일정 데이터를 FullCalendar 형식으로 변환
     */
    const events = useMemo(
        () => schedules.map(toCalendarEvent),
        [schedules]
    );

    /**
     * 날짜별 공휴일 목록
     */
    const holidaysByDate = useMemo(() => {
        const result = new Map<string, string[]>();

        for (const holiday of holidays) {
            if (holiday.is_holiday !== "Y") {
                continue;
            }

            const names =
                result.get(holiday.holiday_date) ?? [];

            names.push(holiday.holiday_name);

            result.set(holiday.holiday_date, names);
        }

        return result;
    }, [holidays]);

    /**
     * 공휴일 날짜 및 명칭 표시
     */
    const renderHolidayDate = useCallback(
        (info: { date: Date; text: string }) => {
            const names = holidaysByDate.get(
                getKoreanDateKey(info.date)
            );

            if (!names?.length) {
                return info.text;
            }

            return (
                <span className="schedule-holiday-date">
                    <span>{info.text}</span>

                    <span className="schedule-holiday-name">
                        {names.join(" · ")}
                    </span>
                </span>
            );
        },
        [holidaysByDate]
    );

    /**
     * 캘린더 조회 기간 또는 보기 방식 변경
     */
    const handleDatesSet = useCallback(
        (info: DatesSetInfo) => {
            setTitle(info.view.title);

            switch (info.view.type) {
                case "timeGridDay":
                    setView("day");
                    break;

                case "timeGridWeek":
                    setView("week");
                    break;

                case "dayGridMonth":
                    setView("month");
                    break;
            }

            onRangeChange?.({
                start_dt: info.start.toISOString(),
                end_dt: info.end.toISOString()
            });
        },
        [onRangeChange]
    );

    /**
     * 일간 / 주간 / 월간 전환
     */
    function handleViewChange(nextView: CalendarView) {
        if (view === nextView) {
            return;
        }

        calendarRef.current
            ?.getApi()
            .changeView(CALENDAR_VIEWS[nextView]);
    }

    /**
     * 날짜 또는 시간 칸 클릭
     */
    const handleDateClick = useCallback(
        (info: DateClickInfo) => {
            if (!canCreate) {
                return;
            }

            onCreate(
                createScheduleSelection(
                    info.date,
                    info.allDay
                )
            );
        },
        [canCreate, onCreate]
    );

    /**
     * 날짜 또는 시간 범위 선택
     */
    const handleSelect = useCallback(
        (info: DateSelectInfo) => {
            if (!canCreate) {
                return;
            }

            onCreate(
                createScheduleSelection(
                    info.start,
                    info.allDay,
                    info.end
                )
            );

            calendarRef.current?.getApi().unselect();
        },
        [canCreate, onCreate]
    );

    /**
     * 기존 일정 상세 조회
     */
    const handleEventClick = useCallback(
        (info: EventClickInfo) => {
            const [id, originalStartDt] = info.event.id.split("|");
            const scheduleId = Number(id);

            if (
                !Number.isSafeInteger(scheduleId) ||
                scheduleId <= 0
            ) {
                return;
            }

            onEventClick(scheduleId, originalStartDt);
        },
        [onEventClick]
    );

    /**
     * 상단 일정 등록 버튼
     */
    function handleCreate() {
        if (!canCreate) {
            return;
        }

        const date =
            calendarRef.current?.getApi().getDate() ??
            new Date();

        onCreate(
            createDefaultScheduleSelection(date)
        );
    }

    return (
        <section className="schedule-calendar">
            <ScheduleToolbar
                title={title}
                view={view}
                canCreate={canCreate}
                onPrevious={() =>
                    calendarRef.current?.getApi().prev()
                }
                onNext={() =>
                    calendarRef.current?.getApi().next()
                }
                onToday={() =>
                    calendarRef.current?.getApi().today()
                }
                onViewChange={handleViewChange}
                onCreate={handleCreate}
            />

            <div className="schedule-calendar-body">
                <FullCalendar
                    ref={calendarRef}
                    plugins={CALENDAR_PLUGINS}
                    className="erp-fullcalendar"

                    locale={koLocale}
                    timeZone={CALENDAR_SETTINGS.TIME_ZONE}
                    firstDay={CALENDAR_SETTINGS.FIRST_DAY}

                    initialView={
                        CALENDAR_VIEWS[DEFAULT_CALENDAR_VIEW]
                    }

                    headerToolbar={false}
                    footerToolbar={false}

                    height="100%"
                    weekends={true}
                    fixedWeekCount={false}
                    nowIndicator={true}

                    allDaySlot={true}
                    allDayText="종일"

                    slotMinTime={
                        CALENDAR_SETTINGS.SLOT_MIN_TIME
                    }
                    slotMaxTime={
                        CALENDAR_SETTINGS.SLOT_MAX_TIME
                    }
                    slotDuration={
                        CALENDAR_SETTINGS.SLOT_DURATION
                    }
                    slotHeaderInterval={
                        CALENDAR_SETTINGS.SLOT_LABEL_INTERVAL
                    }
                    scrollTime={
                        CALENDAR_SETTINGS.SCROLL_TIME
                    }

                    slotMinHeight={26}

                    slotHeaderFormat={{
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false
                    }}

                    eventTimeFormat={{
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false
                    }}

                    eventDisplay="block"

                    editable={false}
                    eventStartEditable={false}
                    eventDurationEditable={false}

                    selectable={canCreate}
                    selectMinDistance={5}

                    views={{
                        dayGridMonth: {
                            dayMaxEvents: 3,
                            displayEventEnd: false,
                            dayCellTopContent: renderHolidayDate
                        },
                        timeGridWeek: {
                            displayEventEnd: true,
                            dayHeaderContent: renderHolidayDate
                        },
                        timeGridDay: {
                            displayEventEnd: true,
                            dayHeaderContent: renderHolidayDate
                        }
                    }}

                    events={events}

                    datesSet={handleDatesSet}
                    dateClick={handleDateClick}
                    select={handleSelect}
                    eventClick={handleEventClick}
                />
            </div>
        </section>
    );
}
