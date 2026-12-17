"use client";

import {
    useCallback,
    useRef,
    useState
} from "react";

import ScheduleManagement from "./ScheduleManagement";

import {
    SCHEDULE_TYPES,
    SCHEDULE_COLORS,
    type ScheduleInput
} from "@/features/schedules/types";

import type {
    ScheduleScopeOption,
    ScheduleModalDetail
} from "@/features/schedules/schedule-form";

/**
 * 개발 환경 미리보기 전용 일정 범위
 */
const MOCK_SCOPES: ScheduleScopeOption[] = [
    {
        schedule_type: SCHEDULE_TYPES.PERSONAL,
        department_id: null,
        label: "개인 일정"
    },
    {
        schedule_type: SCHEDULE_TYPES.DEPARTMENT,
        department_id: 1,
        label: "부서 일정 · 인사팀"
    },
    {
        schedule_type: SCHEDULE_TYPES.COMPANY,
        department_id: null,
        label: "전사 일정"
    }
];

/**
 * 임시 일정 상세 데이터 생성
 */
function createMockSchedule(
    scheduleId: number,
    input: ScheduleInput
): ScheduleModalDetail {
    return {
        ...input,

        schedule_id: scheduleId,

        employee_name: "테스트 사용자",

        department_name:
            input.schedule_type === SCHEDULE_TYPES.DEPARTMENT
                ? "인사팀"
                : null,

        access: {
            can_update: true,
            can_delete: true
        }
    };
}

const MOCK_SCHEDULES: ScheduleModalDetail[] = [
    createMockSchedule(1, {
        schedule_type: SCHEDULE_TYPES.PERSONAL,
        department_id: null,
        schedule_title: "주간 업무회의",
        start_dt: "2026-12-16T09:00:00+09:00",
        end_dt: "2026-12-16T10:00:00+09:00",
        is_all_day: false,
        location: "회의실 A",
        description: "주간 업무 진행 상황 공유",
        color_code: SCHEDULE_COLORS.BLUE
    }),

    createMockSchedule(2, {
        schedule_type: SCHEDULE_TYPES.DEPARTMENT,
        department_id: 1,
        schedule_title: "인사팀 회의",
        start_dt: "2026-12-16T13:30:00+09:00",
        end_dt: "2026-12-16T15:00:00+09:00",
        is_all_day: false,
        location: "회의실 B",
        description: null,
        color_code: SCHEDULE_COLORS.GREEN
    }),

    createMockSchedule(3, {
        schedule_type: SCHEDULE_TYPES.COMPANY,
        department_id: null,
        schedule_title: "시스템 정기점검",
        start_dt: "2026-12-17T00:00:00+09:00",
        end_dt: "2026-12-18T00:00:00+09:00",
        is_all_day: true,
        location: null,
        description: "전사 시스템 정기점검",
        color_code: SCHEDULE_COLORS.PURPLE
    }),

    createMockSchedule(4, {
        schedule_type: SCHEDULE_TYPES.PERSONAL,
        department_id: null,
        schedule_title: "프로젝트 검토",
        start_dt: "2026-12-18T10:00:00+09:00",
        end_dt: "2026-12-18T11:30:00+09:00",
        is_all_day: false,
        location: null,
        description: null,
        color_code: SCHEDULE_COLORS.ORANGE
    }),

    createMockSchedule(5, {
        schedule_type: SCHEDULE_TYPES.COMPANY,
        department_id: null,
        schedule_title: "사내 교육",
        start_dt: "2026-12-21T09:00:00+09:00",
        end_dt: "2026-12-21T12:00:00+09:00",
        is_all_day: false,
        location: "교육장",
        description: null,
        color_code: SCHEDULE_COLORS.PINK
    })
];

/**
 * 미리보기 전용 일정 관리 컴포넌트
 *
 * 실제 API 연동 전 React 상태를 이용하여
 * 일정 등록 / 조회 / 수정 / 삭제를 확인한다.
 */
export default function ScheduleCalendarPreview() {
    const nextIdRef = useRef(6);

    const [schedules, setSchedules] =
        useState<ScheduleModalDetail[]>(MOCK_SCHEDULES);

    /**
     * 일정 상세 조회
     */
    const handleLoadDetail = useCallback(
        (scheduleId: number): ScheduleModalDetail => {
            const schedule = schedules.find(
                (item) =>
                    item.schedule_id === scheduleId
            );

            if (!schedule) {
                throw new Error(
                    "존재하지 않는 일정입니다."
                );
            }

            return schedule;
        },
        [schedules]
    );

    /**
     * 일정 등록 및 수정
     */
    function handleSave(
        scheduleId: number | null,
        input: ScheduleInput
    ) {
        // 신규 일정
        if (scheduleId === null) {
            const newSchedule = createMockSchedule(
                nextIdRef.current++,
                input
            );

            setSchedules((current) => [
                ...current,
                newSchedule
            ]);

            return;
        }

        // 기존 일정 수정
        const target = schedules.find(
            (item) =>
                item.schedule_id === scheduleId
        );

        if (!target) {
            throw new Error(
                "존재하지 않는 일정입니다."
            );
        }

        if (!target.access.can_update) {
            throw new Error(
                "일정 수정 권한이 없습니다."
            );
        }

        setSchedules((current) =>
            current.map((item) =>
                item.schedule_id === scheduleId
                    ? {
                        ...item,
                        ...input
                    }
                    : item
            )
        );
    }

    /**
     * 일정 삭제
     */
    function handleDelete(scheduleId: number) {
        const target = schedules.find(
            (item) =>
                item.schedule_id === scheduleId
        );

        if (!target) {
            throw new Error(
                "존재하지 않는 일정입니다."
            );
        }

        if (!target.access.can_delete) {
            throw new Error(
                "일정 삭제 권한이 없습니다."
            );
        }

        setSchedules((current) =>
            current.filter(
                (item) =>
                    item.schedule_id !== scheduleId
            )
        );
    }

    return (
        <ScheduleManagement
            schedules={schedules}
            createScopes={MOCK_SCOPES}
            onLoadDetail={handleLoadDetail}
            onSave={handleSave}
            onDelete={handleDelete}
            recurrenceEnabled={false}
        />
    );
}
