"use client";

import Checkbox from "@/components/common/Checkbox";
import Input from "@/components/common/Input";
import Select from "@/components/common/Select";
import Textarea from "@/components/common/Textarea";

import { Check } from "lucide-react";

import {
    SCHEDULE_COLORS,
    SCHEDULE_RECURRENCE_FREQUENCIES,
    SCHEDULE_RECURRENCE_END_TYPES,
    type ScheduleRecurrence,
    type ScheduleRecurrenceWeekday
} from "@/features/schedules/types";

import {
    SCHEDULE_LIMITS,
    getDefaultScheduleColor,
    getScheduleColorStyle,
    SCHEDULE_RECURRENCE_WEEKDAY_LABELS
} from "@/features/schedules/schedule-policy";

import {
    getScheduleScopeKey,
    type ScheduleScopeOption,
    type ScheduleFormValues
} from "@/features/schedules/schedule-form";

const COLOR_OPTIONS =
    Object.values(SCHEDULE_COLORS);

interface ScheduleFormProps {
    values: ScheduleFormValues;
    scopes: readonly ScheduleScopeOption[];
    readOnly: boolean;
    disabled: boolean;
    scopeLocked: boolean;
    showRecurrence?: boolean;
    recurrenceStartDate?: string;
    onChange: (
        patch: Partial<ScheduleFormValues>
    ) => void;
}

/**
 * 일정 등록 / 조회 / 수정 공통 입력 폼
 */
export default function ScheduleForm({
                                         values,
                                         scopes,
                                         readOnly,
                                         disabled,
                                         scopeLocked,
                                         showRecurrence = true,
                                         recurrenceStartDate,
                                         onChange
                                     }: ScheduleFormProps) {
    return (
        <fieldset
            className="schedule-form-fields"
            disabled={readOnly || disabled}
        >
            {/* 일정 제목 */}
            <label className="schedule-form-field">
                <span>일정 제목 *</span>

                <Input
                    type="text"
                    value={values.title}
                    maxLength={
                        SCHEDULE_LIMITS.TITLE_MAX_LENGTH
                    }
                    placeholder="일정 제목을 입력하세요."
                    required
                    onChange={(event) =>
                        onChange({
                            title: event.target.value
                        })
                    }
                />
            </label>

            {/* 일정 구분 */}
            <label className="schedule-form-field">
                <span>일정 구분 *</span>

                <Select
                    value={values.scopeKey}
                    disabled={scopeLocked}
                    required
                    onChange={(event) => {
                        const scope = scopes.find(
                            (item) =>
                                getScheduleScopeKey(item) ===
                                event.target.value
                        );

                        if (!scope) {
                            return;
                        }

                        onChange({
                            scopeKey:
                                getScheduleScopeKey(scope),

                            attendeeIds: [],
                            colorCode:
                                getDefaultScheduleColor(
                                    scope.schedule_type
                                )
                        });
                    }}
                >
                    {scopes.length === 0 && (
                        <option value="">
                            등록 가능한 일정 구분 없음
                        </option>
                    )}

                    {scopes.map((scope) => (
                        <option
                            key={getScheduleScopeKey(scope)}
                            value={getScheduleScopeKey(scope)}
                        >
                            {scope.label}
                        </option>
                    ))}
                </Select>
            </label>

            {/* 종일 일정 */}
            <label className="schedule-all-day">
                <Checkbox

                    checked={values.isAllDay}
                    onChange={(event) =>
                        onChange({
                            isAllDay: event.target.checked
                        })
                    }
                />

                <span>종일 일정</span>
            </label>

            {/* 날짜 및 시간 */}
            <div className="schedule-form-columns">
                <label className="schedule-form-field">
                    <span>시작일 *</span>

                    <Input
                        type="date"
                        value={values.startDate}
                        required
                        onChange={(event) => {
                            const startDate = event.target.value;

                            onChange({
                                startDate,

                                endDate:
                                    startDate > values.endDate
                                        ? startDate
                                        : values.endDate,
                                recurrence: recurrenceStartDate
                                    ? values.recurrence
                                    : updateStartDate(
                                        values.recurrence,
                                        startDate
                                    )
                            });
                        }}
                    />
                </label>

                <label className="schedule-form-field">
                    <span>종료일 *</span>

                    <Input
                        type="date"
                        value={values.endDate}
                        min={values.startDate}
                        required
                        onChange={(event) =>
                            onChange({
                                endDate: event.target.value
                            })
                        }
                    />
                </label>

                {!values.isAllDay && (
                    <>
                        <label className="schedule-form-field">
                            <span>시작 시간 *</span>

                            <Input
                                type="time"
                                value={values.startTime}
                                required
                                onChange={(event) =>
                                    onChange({
                                        startTime:
                                        event.target.value
                                    })
                                }
                            />
                        </label>

                        <label className="schedule-form-field">
                            <span>종료 시간 *</span>

                            <Input
                                type="time"
                                value={values.endTime}
                                required
                                onChange={(event) =>
                                    onChange({
                                        endTime:
                                        event.target.value
                                    })
                                }
                            />
                        </label>
                    </>
                )}
            </div>

            {/* 반복 일정 설정 */}
            {showRecurrence && (
                <RecurrenceFields
                    values={values}
                    onChange={onChange}
                    anchorDate={
                        recurrenceStartDate ?? values.startDate
                    }
                />
            )}

            {/* 일정 색상 */}
            <div className="schedule-form-field">
                <span>일정 색상</span>

                <div
                    className="schedule-color-options"
                    role="group"
                    aria-label="일정 색상"
                >
                    {COLOR_OPTIONS.map((color) => {
                        const style =
                            getScheduleColorStyle(color);

                        const selected =
                            color === values.colorCode;

                        return (
                            <button
                                key={color}
                                type="button"
                                className={
                                    `schedule-color-option ${
                                        selected
                                            ? "is-selected"
                                            : ""
                                    }`
                                }
                                style={{
                                    backgroundColor:
                                    style.backgroundColor,

                                    borderColor:
                                    style.borderColor,

                                    color:
                                    style.textColor
                                }}
                                aria-label={style.label}
                                aria-pressed={selected}
                                title={style.label}
                                onClick={() =>
                                    onChange({
                                        colorCode: color
                                    })
                                }
                            >
                                {selected && (
                                    <Check size={16} />
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* 장소 */}
            <label className="schedule-form-field">
                <span>장소</span>

                <Input
                    type="text"
                    value={values.location}
                    maxLength={
                        SCHEDULE_LIMITS.LOCATION_MAX_LENGTH
                    }
                    placeholder="장소를 입력하세요."
                    onChange={(event) =>
                        onChange({
                            location: event.target.value
                        })
                    }
                />
            </label>

            {/* 상세 내용 */}
            <label className="schedule-form-field">
                <span>상세 내용</span>

                <Textarea
                    value={values.description}
                    rows={4}
                    maxLength={
                        SCHEDULE_LIMITS.DESCRIPTION_MAX_LENGTH
                    }
                    placeholder="일정 내용을 입력하세요."
                    onChange={(event) =>
                        onChange({
                            description: event.target.value
                        })
                    }
                />
            </label>
        </fieldset>
    );
}

/** 표시 순서는 캘린더의 일요일 시작 기준과 동일 */
const WEEKDAYS: ScheduleRecurrenceWeekday[] = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function getDateWeekday(date: string): ScheduleRecurrenceWeekday | undefined {
    return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

/** 시작 요일과 반복 요일 간 불일치 방지 */
function updateStartDate(
    recurrence: ScheduleRecurrence | null,
    startDate: string,
): ScheduleRecurrence | null {
    if (!recurrence) return null;
    const weekday = getDateWeekday(startDate);
    return {
        ...recurrence,
        repeat_weekdays: recurrence.frequency === "WEEKLY" && weekday
            ? [...new Set([...(recurrence.repeat_weekdays ?? []), weekday])]
            : recurrence.repeat_weekdays,
        repeat_until: recurrence.repeat_until && recurrence.repeat_until < startDate
            ? startDate : recurrence.repeat_until,
    };
}

/** 반복 설정을 선택한 경우에만 추가 옵션 표시 */
function RecurrenceFields({
    values,
    onChange,
    anchorDate
}: Pick<ScheduleFormProps, "values" | "onChange"> & {
    anchorDate: string;
}) {
    const rule = values.recurrence;
    const current = rule?.frequency === "WEEKLY" && rule.repeat_interval === 2
        ? "BIWEEKLY" : rule?.frequency ?? "NONE";
    const startWeekday = getDateWeekday(anchorDate);

    function setRule(next: ScheduleRecurrence | null) {
        onChange({ recurrence: next });
    }

    function changeFrequency(value: string) {
        if (value === "NONE") {
            setRule(null);
            return;
        }
        const frequency = value === "BIWEEKLY"
            ? SCHEDULE_RECURRENCE_FREQUENCIES.WEEKLY
            : Object.values(SCHEDULE_RECURRENCE_FREQUENCIES).find(item => item === value);
        if (!frequency) return;
        const weekdays = frequency === "WEEKLY"
            ? [...new Set([...(rule?.repeat_weekdays ?? []), ...(startWeekday ? [startWeekday] : [])])]
            : null;
        setRule({
            frequency,
            repeat_interval: value === "BIWEEKLY" ? 2 : 1,
            repeat_weekdays: weekdays,
            end_type: rule?.end_type ?? "NEVER",
            repeat_until: rule?.repeat_until ?? null,
            repeat_count: rule?.repeat_count ?? null,
        });
    }

    return (
        <div className="schedule-recurrence-fields">
            <label className="schedule-form-field">
                <span>반복 설정</span>
                <Select value={current} onChange={event => changeFrequency(event.target.value)}>
                    <option value="NONE">반복 안 함</option>
                    <option value="DAILY">매일</option>
                    <option value="WEEKLY">매주</option>
                    <option value="BIWEEKLY">격주</option>
                    <option value="MONTHLY">매월</option>
                    <option value="YEARLY">매년</option>
                </Select>
            </label>

            {rule && (
                <>
                    {rule.frequency === "WEEKLY" && (
                        <div className="schedule-form-field">
                            <span>반복 요일</span>
                            <div className="schedule-weekdays" role="group" aria-label="반복 요일">
                                {WEEKDAYS.map(day => {
                                    const checked = rule.repeat_weekdays?.includes(day) ?? false;
                                    return (
                                        <button
                                            key={day}
                                            type="button"
                                            aria-pressed={checked}
                                            disabled={day === startWeekday}
                                            className={checked ? "is-selected" : ""}
                                            onClick={() => setRule({
                                                ...rule,
                                                repeat_weekdays: checked
                                                    ? (rule.repeat_weekdays ?? []).filter(item => item !== day)
                                                    : [...(rule.repeat_weekdays ?? []), day],
                                            })}
                                        >
                                            {SCHEDULE_RECURRENCE_WEEKDAY_LABELS[day]}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <label className="schedule-form-field">
                        <span>반복 종료</span>
                        <Select value={rule.end_type} onChange={event => {
                            const endType = Object.values(SCHEDULE_RECURRENCE_END_TYPES)
                                .find(item => item === event.target.value);
                            if (!endType) return;
                            setRule({
                                ...rule,
                                end_type: endType,
                                repeat_until: endType === "UNTIL" ? anchorDate : null,
                                repeat_count: endType === "COUNT" ? 1 : null,
                            });
                        }}>
                            <option value="NEVER">종료 없음</option>
                            <option value="UNTIL">종료일 지정</option>
                            <option value="COUNT">반복 횟수 지정</option>
                        </Select>
                    </label>

                    {rule.end_type === "UNTIL" && (
                        <label className="schedule-form-field">
                            <span>반복 종료일 *</span>
                            <Input type="date" required min={anchorDate}
                                value={rule.repeat_until ?? ""}
                                onChange={event => setRule({
                                    ...rule, repeat_until: event.target.value || null,
                                })} />
                        </label>
                    )}
                    {rule.end_type === "COUNT" && (
                        <label className="schedule-form-field">
                            <span>반복 횟수 *</span>
                            <Input type="number" min={1} max={2147483647} step={1} required
                                value={rule.repeat_count ?? ""}
                                onChange={event => setRule({
                                    ...rule,
                                    repeat_count: event.target.value ? Number(event.target.value) : null,
                                })} />
                        </label>
                    )}
                </>
            )}
        </div>
    );
}
