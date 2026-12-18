"use client";

import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";

import type { CurrentUser } from "@/components/providers/AuthProvider";

/**
 * 홈 상단에 표시할 최소한의 사용자 정보
 *
 * 기존 AuthProvider 조회 결과를 재사용하여 별도의 사원 조회 요청을 하지 않는다.
 */
interface DashboardGreetingProps {
    user: Pick<CurrentUser, "employeeName" | "employeeNumber" | "departmentName">;
}

/**
 * 한국 표준시 기준 날짜 표시 형식
 */
const DATE_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
});

/**
 * 날짜 변경 확인 주기 (30초)
 *
 * 현재 날짜의 문자열만 확인하며 서버 API를 호출하지 않는다.
 */
const DATE_REFRESH_INTERVAL = 30000;

/**
 * 사용자 정보 및 현재 날짜 표시
 *
 * - 로그인 사용자 정보는 부모 화면에서 전달받는다.
 * - 내 정보 버튼 및 계정 관리 기능은 공통 헤더에서 별도로 개선한다.
 */
export default function DashboardGreeting({ user }: DashboardGreetingProps) {
    // 최초 화면 진입 시 한국 표준시 기준 날짜를 저장한다.
    const [date, setDate] = useState(
        () => DATE_FORMATTER.format(new Date()),
    );

    useEffect(() => {
        // 자정 이후 또는 브라우저에 다시 접근한 경우 날짜를 갱신한다.
        function refreshDate() {
            setDate(DATE_FORMATTER.format(new Date()));
        }

        const timer = window.setInterval(
            refreshDate,
            DATE_REFRESH_INTERVAL,
        );

        window.addEventListener("focus", refreshDate);

        // 화면 종료 시 타이머와 이벤트 리스너를 정리한다.
        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", refreshDate);
        };
    }, []);

    return (
        <section className="panel dashboard-greeting">
            {/* 로그인 사용자 인사말 및 기본 사원 정보 */}
            <div className="dashboard-greeting-info">
                <h1 className="dashboard-greeting-title">
                    안녕하세요, {user.employeeName}님.
                </h1>

                {/* 소속 부서 및 실제 사번 (내부 사원 ID와 구분) */}
                <p className="dashboard-greeting-detail">
                    {user.departmentName} · {user.employeeNumber}
                </p>
            </div>

            {/* 한국 표준시 기준 현재 날짜를 상단 카드 우측에 배치한다. */}
            <p className="dashboard-greeting-date">
                <CalendarDays size={24} aria-hidden="true" />
                <span>{date}</span>
            </p>
        </section>
    );
}
