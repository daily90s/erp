import type { ReactNode } from "react";
import Image from "next/image";
import "@/styles/auth.css";

/**
 * 인증 화면 공통 레이아웃
 *
 * - 로그인, 회원가입, 비밀번호 찾기 및 변경 화면에서 공통 사용
 * - 배경과 브랜드 영역은 유지하고 각 경로의 화면만 교체
 * - 인증 및 접근 제어는 기존 각 페이지에서 담당
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
    return (
        <div className="auth-layout">
            {/* 공통 브랜드 영역: 로그인 전 화면에서 동일하게 표시 */}
            <header className="auth-brand">
                <span className="auth-brand-symbol" aria-hidden="true">
                    <Image
                        src="/images/auth/erp-logo.png"
                        alt=""
                        width={160}
                        height={160}
                        className="auth-brand-image"
                    />
                </span>
                <div className="auth-brand-copy">
                    <span className="auth-brand-name">ERP SYSTEM</span>
                    <span className="auth-brand-description">사내 통합관리 시스템</span>
                </div>
            </header>

            {/* 우측 인증 영역: 개별 화면의 카드 및 기존 처리 기능 유지 */}
            <div className="auth-content">{children}</div>
        </div>
    );
}
