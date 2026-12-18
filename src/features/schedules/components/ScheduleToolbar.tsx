"use client";

import Button from "@/components/common/Button";

import {
    ChevronLeft,
    ChevronRight,
    Plus
} from "lucide-react";

import type {
    CalendarView
} from "@/features/schedules/types";

import {
    CALENDAR_VIEW_LABELS,
    CALENDAR_VIEW_ORDER
} from "@/features/schedules/schedule-policy";

interface ScheduleToolbarProps {
    title: string;
    view: CalendarView;
    canCreate: boolean;
    onPrevious: () => void;
    onNext: () => void;
    onToday: () => void;
    onViewChange: (view: CalendarView) => void;
    onCreate: () => void;
}

/**
 * 일정 관리 캘린더 상단 툴바
 */
export default function ScheduleToolbar({
                                            title,
                                            view,
                                            canCreate,
                                            onPrevious,
                                            onNext,
                                            onToday,
                                            onViewChange,
                                            onCreate
                                        }: ScheduleToolbarProps) {
    return (
        <div className="schedule-toolbar">
            <div className="schedule-toolbar-start">
                <h2 className="schedule-toolbar-title" aria-live="polite">
                    {title}
                </h2>
                <div className="schedule-navigation">
                    <button type="button" className="schedule-nav-button" onClick={onPrevious} aria-label="이전 기간">
                        <ChevronLeft size={18} />
                    </button>
                    <button type="button" className="schedule-today-button" onClick={onToday}>오늘</button>
                    <button type="button" className="schedule-nav-button" onClick={onNext} aria-label="다음 기간">
                        <ChevronRight size={18} />
                    </button>
                </div>
            </div>
            <div className="schedule-toolbar-end">
                <div className="schedule-view-switch" role="group" aria-label="캘린더 보기 방식">
                    {CALENDAR_VIEW_ORDER.map((item) => (
                        <button
                            key={item}
                            type="button"
                            className={`schedule-view-button ${view === item ? "is-selected" : ""}`}
                            aria-pressed={view === item}
                            onClick={() => onViewChange(item)}
                        >
                            {CALENDAR_VIEW_LABELS[item]}
                        </button>
                    ))}
                </div>
                <Button variant="primary" disabled={!canCreate} onClick={onCreate}>
                    <Plus size={17} />
                    일정 등록
                </Button>
            </div>
        </div>
    );
}
