"use client";

import {
    useCommonCodes,
} from "@/features/common-codes/CommonCodeProvider";

import Checkbox from "@/components/common/Checkbox";
import Input from "@/components/common/Input";
import Select from "@/components/common/Select";
import Textarea from "@/components/common/Textarea";

import { Check } from "lucide-react";
import {
    Fragment,
} from "react";

import {
    SCHEDULE_TYPE_LABELS,
    SCHEDULE_COLORS,
    SCHEDULE_RECURRENCE_FREQUENCIES,
    SCHEDULE_RECURRENCE_END_TYPES,
    type ScheduleRecurrence,
    type ScheduleRecurrenceWeekday
} from "@/features/schedules/types";

import {
    SCHEDULE_LIMITS,
    getDefaultScheduleColor,
    getScheduleColorStyle
} from "@/features/schedules/schedule-policy";

import {
    getScheduleScopeKey,
    type ScheduleScopeOption,
    type ScheduleFormValues
} from "@/features/schedules/schedule-form";

import {
    SCHEDULE_REMINDER_MINUTES,
    SCHEDULE_REMINDER_LABELS
} from "@/features/schedules/reminder-policy";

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

    /** 개별 반복 회차 수정에서는 원본의 알림 설정을 잠근다. */
    reminderLocked?: boolean;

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
                                         reminderLocked = false,
                                         onChange
                                     }: ScheduleFormProps) {
    // 공통코드에서 일정 표시 명칭과 색상 정렬 순서 조회
    const { label, groups } = useCommonCodes();

    const colors =
        groups.find(group => group.group_code === "SCHEDULE_COLOR")
            ?.codes.map(item => item.code) ?? COLOR_OPTIONS;

    const orderedColors = [...COLOR_OPTIONS].sort(
        (a, b) => colors.indexOf(a) - colors.indexOf(b)
    );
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
                            {label("SCHEDULE_TYPE", scope.schedule_type) + (
                                scope.label.startsWith(SCHEDULE_TYPE_LABELS[scope.schedule_type])
                                    ? scope.label.slice(SCHEDULE_TYPE_LABELS[scope.schedule_type].length)
                                    : ""
                            )}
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

            {/* 일정 시작 전 예약 알림 설정 */}
            <label className="schedule-form-field">
                <span>알림</span>

                <Select
                    value={
                        values.reminderMinutes === null
                            ? "NONE"
                            : String(values.reminderMinutes)
                    }
                    disabled={reminderLocked}
                    onChange={(event) => {
                        const selected = event.target.value;

                        if (selected === "NONE") {
                            onChange({
                                reminderMinutes: null
                            });
                            return;
                        }

                        // 허용된 분 단위 값만 폼 상태에 반영한다.
                        // 빈 문자열을 숫자로 변환하여 0분이 되는 경우를 방지한다.
                        const minutes = SCHEDULE_REMINDER_MINUTES.find(
                            (item) => String(item) === selected
                        );

                        if (minutes !== undefined) {
                            onChange({
                                reminderMinutes: minutes
                            });
                        }
                    }}
                >
                    <option value="NONE">알림 안 함</option>

                    {SCHEDULE_REMINDER_MINUTES.map((minutes) => (
                        <option
                            key={minutes}
                            value={String(minutes)}
                        >
                            {SCHEDULE_REMINDER_LABELS[minutes]}
                        </option>
                    ))}
                </Select>

                {reminderLocked && !readOnly && (
                    <small className="text-xs text-slate-500">
                        알림 시간은 전체 반복 일정에서 변경할 수 있습니다.
                    </small>
                )}

                {values.isAllDay && values.reminderMinutes !== null && (
                    <small className="text-xs text-slate-500">
                        종일 일정은 시작일 오전 0시를 기준으로 알림을 발송합니다.
                    </small>
                )}
            </label>

            {/* 일정 색상 */}
            <div className="schedule-form-field">
                <span>일정 색상</span>

                <div
                    className="schedule-color-options"
                    role="group"
                    aria-label="일정 색상"
                >
                    {orderedColors.map((color) => {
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
                                aria-label={label("SCHEDULE_COLOR", color)}
                                aria-pressed={selected}
                                title={label("SCHEDULE_COLOR", color)}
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
    // 반복 일정 공통코드의 표시 명칭 및 정렬 정보
    const { label, groups } = useCommonCodes();

    /**
     * 업무에 정의된 선택값의 표시 순서 정렬
     *
     * 공통코드의 정렬 순서를 사용하며 미조회 시 기본 순서를 유지합니다.
     */
    const ordered = (
        group: string,
        defaults: readonly string[]
    ) => {
        const order =
            groups.find(item => item.group_code === group)
                ?.codes.map(item => item.code) ?? defaults;

        return [...defaults].sort(
            (a, b) => order.indexOf(a) - order.indexOf(b)
        );
    };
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
                    {/* 격주는 저장 코드가 아닌 매주 반복의 화면 선택값 */}
                    {ordered(
                        "SCHEDULE_RECURRENCE_FREQUENCY",
                        Object.values(SCHEDULE_RECURRENCE_FREQUENCIES)
                    ).map(frequency => (
                        <Fragment key={frequency}>
                            <option value={frequency}>
                                {label("SCHEDULE_RECURRENCE_FREQUENCY", frequency)}
                            </option>
                            {frequency === "WEEKLY" && <option value="BIWEEKLY">격주</option>}
                        </Fragment>
                    ))}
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
                                            {label("SCHEDULE_RECURRENCE_WEEKDAY", day)}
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
                            {ordered(
                                "SCHEDULE_RECURRENCE_END_TYPE",
                                Object.values(SCHEDULE_RECURRENCE_END_TYPES)
                            ).map(end => (
                                <option
                                    key={end}
                                    value={end}
                                >
                                    {label("SCHEDULE_RECURRENCE_END_TYPE", end)}
                                </option>
                            ))}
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
