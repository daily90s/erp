import { notFound } from "next/navigation";
import {
    CONSENT_TYPE,
    type ConsentType,
} from "@/features/terms/constants";
import { TERMS_CONTENT } from "@/features/terms/content";

/**
 * 약관 페이지 Props
 */
interface TermsPageProps {
    params: Promise<{
        type: string;
    }>;
}

/**
 * URL 경로별 약관 유형 매핑
 */
const TERMS_TYPE_MAP: Record<string, ConsentType> = {
    service: CONSENT_TYPE.TERMS,
    privacy: CONSENT_TYPE.PRIVACY,
    "notification-sms": CONSENT_TYPE.NOTIFICATION_SMS,
    "notification-email": CONSENT_TYPE.NOTIFICATION_EMAIL,
};

/**
 * 약관 전문 조회 페이지
 *
 * - URL 경로에 따른 약관 유형 확인
 * - 약관 제목 및 버전 표시
 * - 약관 전문 출력
 * - 존재하지 않는 약관 접근 시 404 처리
 * - 로그인 여부와 관계없이 약관 열람 허용
 */
export default async function TermsPage({
                                            params,
                                        }: TermsPageProps) {

    /**
     * 동적 라우팅 파라미터 조회
     */
    const { type } = await params;

    /**
     * 약관 유형 유효성 검사
     */
    if (!Object.hasOwn(TERMS_TYPE_MAP, type)) {
        notFound();
    }

    /**
     * 약관 유형 및 전문 조회
     */
    const consentType = TERMS_TYPE_MAP[type];
    const terms = TERMS_CONTENT[consentType];

    return (
        <div className="min-h-screen bg-slate-100 px-4 py-10">
            <div className="mx-auto w-full max-w-4xl rounded-xl bg-white p-10 shadow-lg">

                {/* ERP 시스템 제목 */}
                <div className="mb-8 text-center">
                    <h1 className="text-3xl font-bold text-slate-900">
                        ERP SYSTEM
                    </h1>

                    <p className="mt-2 text-sm text-slate-500">
                        사내 통합관리 시스템
                    </p>
                </div>

                {/* 약관 제목 및 버전 */}
                <div className="mb-8 border-b border-slate-200 pb-6">
                    <h2 className="text-2xl font-semibold text-slate-900">
                        {terms.title}
                    </h2>

                    <p className="mt-2 text-sm text-slate-500">
                        버전: {terms.version}
                    </p>
                </div>

                {/* 개발용 약관 안내 */}
                <div className="mb-8 rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <p className="text-sm text-amber-800">
                        현재 약관은 개발용 초안이며,
                        실제 운영 전 검토 및 확정이 필요합니다.
                    </p>
                </div>

                {/* 약관 전문 */}
                <div className="space-y-8">
                    {terms.sections.map((section, index) => (
                        <section key={index}>

                            {/* 조항 제목 */}
                            <h3 className="mb-3 text-lg font-semibold text-slate-800">
                                {section.title}
                            </h3>

                            {/* 조항 내용 */}
                            <div className="space-y-2">
                                {section.paragraphs.map(
                                    (paragraph, paragraphIndex) => (
                                        <p
                                            key={paragraphIndex}
                                            className="text-sm leading-7 text-slate-600"
                                        >
                                            {paragraph}
                                        </p>
                                    )
                                )}
                            </div>
                        </section>
                    ))}
                </div>

                {/* 하단 구분선 */}
                <div className="mt-10 border-t border-slate-200 pt-6 text-center">
                    <p className="text-xs text-slate-400">
                        ERP SYSTEM · 사내 통합관리 시스템
                    </p>
                </div>
            </div>
        </div>
    );
}