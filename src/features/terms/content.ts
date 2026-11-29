import {
    CONSENT_TYPE,
    CONSENT_VERSION,
    CONSENT_NAME,
    type ConsentType,
} from "./constants";

/**
 * 약관 조항 타입
 */
interface TermsSection {
    title: string;
    paragraphs: string[];
}

/**
 * 약관 정보 타입
 */
interface TermsContent {
    type: ConsentType;
    title: string;
    version: string;
    sections: TermsSection[];
}

/**
 * ERP 시스템 이용약관
 */
export const SERVICE_TERMS: TermsContent = {
    type: CONSENT_TYPE.TERMS,
    title: CONSENT_NAME.TERMS,
    version: CONSENT_VERSION.TERMS,

    sections: [
        {
            title: "제1조 (목적)",
            paragraphs: [
                "본 약관은 회사가 운영하는 ERP 시스템의 이용 조건 및 절차와 사용자의 권리, 의무 및 책임에 관한 사항을 규정함을 목적으로 합니다.",
            ],
        },
        {
            title: "제2조 (용어의 정의)",
            paragraphs: [
                "ERP 시스템이란 회사의 인사, 조직 및 업무 관리를 지원하는 사내 통합관리 시스템을 의미합니다.",
                "사용자란 회사로부터 시스템 이용 자격을 부여받고 회원가입을 완료한 사원을 의미합니다.",
                "계정이란 사용자의 식별 및 시스템 이용을 위해 등록된 아이디와 인증 정보를 의미합니다.",
            ],
        },
        {
            title: "제3조 (이용 자격 및 회원가입)",
            paragraphs: [
                "ERP 시스템은 회사에 등록된 재직 사원을 대상으로 제공됩니다.",
                "사용자는 최초 로그인 및 본인인증 절차를 완료한 후 회원가입을 진행할 수 있습니다.",
                "사용자는 회원가입 시 정확한 정보를 입력하여야 합니다.",
            ],
        },
        {
            title: "제4조 (계정 및 비밀번호 관리)",
            paragraphs: [
                "사용자는 자신의 계정 및 비밀번호를 안전하게 관리하여야 합니다.",
                "사용자는 자신의 계정을 다른 사람에게 양도하거나 공유하여서는 안 됩니다.",
                "계정 도용 또는 보안 사고가 의심되는 경우 즉시 회사의 담당자에게 알려야 합니다.",
            ],
        },
        {
            title: "제5조 (시스템 이용 범위)",
            paragraphs: [
                "사용자는 회사에서 부여한 업무 및 접근 권한의 범위 내에서 시스템을 이용하여야 합니다.",
                "사용자는 업무 목적에 필요한 범위에서 시스템의 정보를 조회하거나 처리할 수 있습니다.",
            ],
        },
        {
            title: "제6조 (사용자의 의무 및 금지행위)",
            paragraphs: [
                "다른 사용자의 계정 또는 개인정보를 무단으로 이용하는 행위를 금지합니다.",
                "부여받지 않은 권한으로 시스템에 접근하는 행위를 금지합니다.",
                "시스템의 데이터를 무단으로 변경, 삭제, 복제 또는 외부로 반출하는 행위를 금지합니다.",
                "시스템의 정상적인 운영을 방해하는 행위를 금지합니다.",
            ],
        },
        {
            title: "제7조 (정보보안 및 기밀 유지)",
            paragraphs: [
                "사용자는 시스템을 통해 취득한 회사의 업무 정보 및 개인정보를 관련 법령과 회사의 보안 정책에 따라 관리하여야 합니다.",
                "사용자는 정당한 권한 또는 법적 근거 없이 해당 정보를 외부에 공개하여서는 안 됩니다.",
            ],
        },
        {
            title: "제8조 (시스템 이용 제한)",
            paragraphs: [
                "회사는 보안 사고, 권한 위반 또는 시스템 운영상의 필요에 따라 필요한 범위에서 사용자의 시스템 이용을 제한할 수 있습니다.",
                "이용 제한은 관련 법령 및 회사의 내부 정책에 따라 처리합니다.",
            ],
        },
        {
            title: "제9조 (퇴직 및 계정 비활성화)",
            paragraphs: [
                "사용자의 퇴직 또는 시스템 이용 자격 상실 시 회사는 해당 계정의 이용을 제한하거나 비활성화할 수 있습니다.",
                "계정 및 관련 정보의 보존과 삭제는 관련 법령 및 회사의 개인정보 관리 정책에 따라 처리합니다.",
            ],
        },
        {
            title: "제10조 (약관의 변경)",
            paragraphs: [
                "회사는 관련 법령 또는 시스템 운영 정책의 변경에 따라 본 약관을 개정할 수 있습니다.",
                "약관이 변경되는 경우 변경 내용과 적용 시점을 사용자에게 안내하며, 필요한 경우 재동의 절차를 진행합니다.",
            ],
        },
    ],
};

/**
 * 개인정보 수집 및 이용 동의
 *
 * 실제 운영 전 개인정보 처리 목적, 법적 근거,
 * 보유 기간 및 처리 주체에 대한 검토 필요
 */
export const PRIVACY_TERMS: TermsContent = {
    type: CONSENT_TYPE.PRIVACY,
    title: CONSENT_NAME.PRIVACY,
    version: CONSENT_VERSION.PRIVACY,

    sections: [
        {
            title: "1. 개인정보 처리 목적",
            paragraphs: [
                "사원 식별 및 회원가입 자격 확인",
                "최초 로그인 및 본인인증",
                "사용자 계정 생성 및 인증",
                "사원 기본정보 및 연락처 관리",
                "사원 주소 정보 관리",
                "조직 관리 및 시스템 접근 권한 관리",
                "시스템 보안 및 운영 관리",
            ],
        },
        {
            title: "2. 개인정보 처리 항목",
            paragraphs: [
                "기존 인사정보: 사번, 성명, 생년월일, 소속 부서, 휴대전화 번호",
                "사원 기본정보: 이메일, 우편번호, 기본 주소, 상세 주소",
                "회원가입 정보: 로그인 아이디, 비밀번호",
                "본인인증 정보: 인증 식별값, 인증 결과 및 인증 일시",
                "비밀번호는 원문이 아닌 해시값으로 저장합니다.",
            ],
        },
        {
            title: "3. 개인정보 보유 및 이용 기간",
            paragraphs: [
                "[운영 전 확정 필요: 개인정보 항목별 보유 및 이용 기간]",
            ],
        },
        {
            title: "4. 개인정보 보호",
            paragraphs: [
                "회사는 개인정보의 안전한 처리를 위하여 접근 권한 관리 및 인증 정보 보호 등 필요한 보호조치를 적용합니다.",
            ],
        },
        {
            title: "5. 동의 거부 권리 및 불이익",
            paragraphs: [
                "[운영 전 확정 필요: 동의에 근거하여 처리하는 개인정보 항목 및 동의 거부에 따른 구체적인 불이익]",
            ],
        },
        {
            title: "6. 외부 본인인증 서비스",
            paragraphs: [
                "ERP 시스템은 회원가입 과정에서 외부 본인인증 서비스를 이용합니다.",
                "[운영 전 확정 필요: 개인정보 처리위탁 또는 제3자 제공 여부, 업체명, 처리 항목 및 관련 고지 사항]",
            ],
        },
        {
            title: "7. 개인정보 관련 문의",
            paragraphs: [
                "[운영 전 확정 필요: 개인정보처리자 명칭 및 담당자 연락처]",
            ],
        },
    ],
};

/**
 * SMS 수신 동의
 */
export const NOTIFICATION_SMS_TERMS: TermsContent = {
    type: CONSENT_TYPE.NOTIFICATION_SMS,
    title: CONSENT_NAME.NOTIFICATION_SMS,
    version: CONSENT_VERSION.NOTIFICATION_SMS,

    sections: [
        {
            title: "1. 알림 수신 목적",
            paragraphs: [
                "회사 공지사항 및 선택적 업무 안내",
                "ERP 시스템 관련 선택적 알림 제공",
            ],
        },
        {
            title: "2. 이용 항목 및 수신 방법",
            paragraphs: [
                "사원 정보에 등록된 휴대전화 번호",
                "SMS를 통한 알림 발송",
            ],
        },
        {
            title: "3. 개인정보 보유 및 이용 기간",
            paragraphs: [
                "[운영 전 확정 필요: 알림 수신 목적의 개인정보 보유 및 이용 기간]",
            ],
        },
        {
            title: "4. 동의 거부 및 철회",
            paragraphs: [
                "사용자는 SMS 수신에 대한 동의를 거부하거나 철회할 수 있습니다.",
                "SMS 수신에 동의하지 않더라도 ERP 시스템 회원가입 및 기본 기능 이용에는 제한이 없습니다.",
            ],
        },
    ],
};

/**
 * 이메일 수신 동의
 */
export const NOTIFICATION_EMAIL_TERMS: TermsContent = {
    type: CONSENT_TYPE.NOTIFICATION_EMAIL,
    title: CONSENT_NAME.NOTIFICATION_EMAIL,
    version: CONSENT_VERSION.NOTIFICATION_EMAIL,

    sections: [
        {
            title: "1. 알림 수신 목적",
            paragraphs: [
                "회사 공지사항 및 선택적 업무 안내",
                "ERP 시스템 관련 선택적 알림 제공",
            ],
        },
        {
            title: "2. 이용 항목 및 수신 방법",
            paragraphs: [
                "사원 기본정보에 등록된 이메일",
                "이메일을 통한 알림 발송",
            ],
        },
        {
            title: "3. 개인정보 보유 및 이용 기간",
            paragraphs: [
                "[운영 전 확정 필요: 알림 수신 목적의 개인정보 보유 및 이용 기간]",
            ],
        },
        {
            title: "4. 동의 거부 및 철회",
            paragraphs: [
                "사용자는 이메일 수신에 대한 동의를 거부하거나 철회할 수 있습니다.",
                "이메일 수신에 동의하지 않더라도 ERP 시스템 회원가입 및 기본 기능 이용에는 제한이 없습니다.",
            ],
        },
    ],
};

/**
 * 약관 유형별 전문 조회
 *
 * - 약관 페이지 및 회원가입 화면에서 공통 사용
 */
export const TERMS_CONTENT: Record<
    ConsentType,
    TermsContent
> = {
    [CONSENT_TYPE.TERMS]: SERVICE_TERMS,
    [CONSENT_TYPE.PRIVACY]: PRIVACY_TERMS,
    [CONSENT_TYPE.NOTIFICATION_SMS]: NOTIFICATION_SMS_TERMS,
    [CONSENT_TYPE.NOTIFICATION_EMAIL]: NOTIFICATION_EMAIL_TERMS,
};