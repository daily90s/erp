"use client";

import {
    useId,
    type FormEvent,
} from "react";

import Button from "@/components/common/Button";
import FormField from "@/components/common/FormField";
import Input from "@/components/common/Input";
import Select from "@/components/common/Select";

import {
    LOG_CATEGORIES,
    LOG_LEVELS,
    LOG_PROCESSES,
    LOG_VIEWER_LIMITS,
} from "../policy";

import type {
    LogListInput,
} from "../api";

import {
    LOG_CATEGORY_LABELS,
    LOG_PROCESS_LABELS,
    getTodayKoreanDate,
} from "../view-utils";

interface LogSearchProps {
    value: LogListInput;
    loading: boolean;
    onChange: (value: LogListInput) => void;
    onSearch: (value: LogListInput) => void;
    onReset: () => void;
}

/**
 * 로그 관리 검색 조건
 *
 * 단순 검색창 대신 기존 FormField, Input, Select를 조합하여
 * 복합 조건을 구성합니다. 입력값 변경만으로 서버를 호출하지 않습니다.
 */
export default function LogSearch({
    value,
    loading,
    onChange,
    onSearch,
    onReset,
}: LogSearchProps) {
    const id = useId();

    /** 검색 버튼과 Enter 입력을 같은 조회 경로로 처리합니다. */
    function handleSubmit(
        event: FormEvent<HTMLFormElement>
    ): void {
        event.preventDefault();

        if (!loading) {
            onSearch(value);
        }
    }

    return (
        <form
            role="search"
            aria-label="로그 검색"
            className="panel log-search"
            onSubmit={handleSubmit}
        >
            <div className="log-search-grid">
                <FormField
                    id={id + "-date"}
                    label="조회 날짜 (KST)"
                >
                    {props => (
                        <Input
                            {...props}
                            type="date"
                            required
                            max={getTodayKoreanDate()}
                            value={value.date}
                            onChange={event => onChange({
                                ...value,
                                date: event.target.value,
                            })}
                        />
                    )}
                </FormField>

                <FormField
                    id={id + "-process"}
                    label="실행 환경"
                >
                    {props => (
                        <Select
                            {...props}
                            value={value.process}
                            onChange={event => onChange({
                                ...value,
                                process: event.target.value as LogListInput["process"],
                            })}
                        >
                            <option value="all">전체</option>

                            {LOG_PROCESSES.map(process => (
                                <option
                                    key={process}
                                    value={process}
                                >
                                    {LOG_PROCESS_LABELS[process]}
                                </option>
                            ))}
                        </Select>
                    )}
                </FormField>

                <FormField
                    id={id + "-category"}
                    label="로그 분류"
                >
                    {props => (
                        <Select
                            {...props}
                            value={value.category}
                            onChange={event => onChange({
                                ...value,
                                category: event.target.value as LogListInput["category"],
                            })}
                        >
                            <option value="all">전체</option>

                            {LOG_CATEGORIES.map(category => (
                                <option
                                    key={category}
                                    value={category}
                                >
                                    {LOG_CATEGORY_LABELS[category]}
                                </option>
                            ))}
                        </Select>
                    )}
                </FormField>

                <FormField
                    id={id + "-level"}
                    label="로그 레벨"
                >
                    {props => (
                        <Select
                            {...props}
                            value={value.level}
                            onChange={event => onChange({
                                ...value,
                                level: event.target.value as LogListInput["level"],
                            })}
                        >
                            <option value="all">전체</option>

                            {LOG_LEVELS.map(level => (
                                <option
                                    key={level}
                                    value={level}
                                >
                                    {level.toUpperCase()}
                                </option>
                            ))}
                        </Select>
                    )}
                </FormField>

                <FormField
                    id={id + "-request"}
                    label="Request ID"
                    className="log-search-request"
                >
                    {props => (
                        <Input
                            {...props}
                            value={value.requestId ?? ""}
                            maxLength={36}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="Request ID 전체 입력"
                            pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
                            title="36자의 Request ID를 입력하세요."
                            onChange={event => onChange({
                                ...value,
                                requestId: event.target.value,
                            })}
                        />
                    )}
                </FormField>

                <FormField
                    id={id + "-keyword"}
                    label="검색어"
                    className="log-search-keyword"
                >
                    {props => (
                        <Input
                            {...props}
                            type="search"
                            value={value.keyword ?? ""}
                            placeholder="메시지, 모듈, 함수명 또는 API 경로"
                            maxLength={LOG_VIEWER_LIMITS.MAX_KEYWORD_LENGTH}
                            onChange={event => onChange({
                                ...value,
                                keyword: event.target.value,
                            })}
                        />
                    )}
                </FormField>

                <div className="log-search-actions">
                    <Button
                        variant="secondary"
                        disabled={loading}
                        onClick={onReset}
                    >
                        초기화
                    </Button>

                    <Button
                        type="submit"
                        variant="search"
                        loading={loading}
                        loadingText="조회 중"
                    >
                        조회
                    </Button>
                </div>
            </div>
        </form>
    );
}
