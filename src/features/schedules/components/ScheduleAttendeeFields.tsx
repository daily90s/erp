"use client";

import Checkbox from "@/components/common/Checkbox";
import EmptyState from "@/components/common/EmptyState";
import Input from "@/components/common/Input";
import LoadingState from "@/components/common/LoadingState";

import { useEffect, useState } from "react";

import type {
    ScheduleType,
    ScheduleAttendeeOption,
} from "@/features/schedules/types";

export type LoadScheduleAttendees = (
    type: ScheduleType,
    departmentId: number | null,
    search: string,
    signal?: AbortSignal,
) => Promise<ScheduleAttendeeOption[]>;

interface ScheduleAttendeeFieldsProps {
    scheduleType: ScheduleType;
    departmentId: number | null;
    selectedIds: readonly number[];
    initialOptions: readonly ScheduleAttendeeOption[];
    disabled: boolean;
    loadOptions: LoadScheduleAttendees;
    onChange: (ids: number[]) => void;
}

/** 참석자 검색 및 선택 */
export default function ScheduleAttendeeFields({
    scheduleType,
    departmentId,
    selectedIds,
    initialOptions,
    disabled,
    loadOptions,
    onChange,
}: ScheduleAttendeeFieldsProps) {
    const [search, setSearch] = useState("");
    const [options, setOptions] = useState<ScheduleAttendeeOption[]>([]);
    const [knownOptions, setKnownOptions] = useState(
        () => new Map(initialOptions.map(item => [item.employee_id, item])),
    );
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        const timeout = setTimeout(async () => {
            setLoading(true);
            setError("");
            try {
                const result = await loadOptions(scheduleType, departmentId, search, controller.signal);
                if (controller.signal.aborted) return;
                setOptions(result);
                setKnownOptions(previous => new Map([
                    ...previous,
                    ...result.map(item => [item.employee_id, item] as const),
                ]));
            } catch (reason) {
                if (!controller.signal.aborted) {
                    setOptions([]);
                    setError(reason instanceof Error ? reason.message : "참석자 조회에 실패했습니다.");
                }
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }, 250);
        return () => {
            clearTimeout(timeout);
            controller.abort();
        };
    }, [scheduleType, departmentId, search, loadOptions]);

    function toggle(id: number) {
        if (selectedIds.includes(id)) {
            onChange(selectedIds.filter(item => item !== id));
        } else if (selectedIds.length < 100) {
            onChange([...selectedIds, id]);
        }
    }

    return (
        <fieldset className="schedule-attendee-fields" disabled={disabled}>
            <legend>참석자 ({selectedIds.length}명)</legend>

            {selectedIds.length > 0 && (
                <div className="schedule-attendee-selected">
                    {selectedIds.map(id => (
                        <button type="button" key={id} onClick={() => toggle(id)}>
                            {knownOptions.get(id)?.employee_name ?? `사원 ${id}`} ×
                        </button>
                    ))}
                </div>
            )}

            <label className="schedule-form-field">
                <span>참석자 검색</span>
                <Input type="search" maxLength={100} value={search}
                    placeholder="사번 또는 사원명"
                    onChange={event => setSearch(event.target.value)} />
            </label>

            {loading && <LoadingState className="schedule-attendee-state" message="참석자를 조회하고 있습니다." />}
            {error && <div role="alert" className="schedule-modal-error">{error}</div>}

            {!loading && !error && (
                <div className="schedule-attendee-options">
                    {options.length === 0 && <EmptyState className="schedule-attendee-state" message="검색 결과가 없습니다." />}
                    {options.map(item => (
                        <label key={item.employee_id}>
                            <Checkbox
                                checked={selectedIds.includes(item.employee_id)}
                                disabled={!selectedIds.includes(item.employee_id) && selectedIds.length >= 100}
                                onChange={() => toggle(item.employee_id)} />
                            <span>{item.employee_name} {item.department_name && `· ${item.department_name}`}</span>
                        </label>
                    ))}
                    {options.length >= 100 && <small>검색어로 참석자를 좁혀 주세요.</small>}
                </div>
            )}
        </fieldset>
    );
}
