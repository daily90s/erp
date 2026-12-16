"use client";

import { Check } from "lucide-react";

import {
    SCHEDULE_COLORS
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

const COLOR_OPTIONS =
    Object.values(SCHEDULE_COLORS);

interface ScheduleFormProps {
    values: ScheduleFormValues;
    scopes: readonly ScheduleScopeOption[];
    readOnly: boolean;
    disabled: boolean;
    scopeLocked: boolean;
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

                <input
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

                <select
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
                </select>
            </label>

            {/* 종일 일정 */}
            <label className="schedule-all-day">
                <input
                    type="checkbox"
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

                    <input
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
                                        : values.endDate
                            });
                        }}
                    />
                </label>

                <label className="schedule-form-field">
                    <span>종료일 *</span>

                    <input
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

                            <input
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

                            <input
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

                <input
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

                <textarea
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