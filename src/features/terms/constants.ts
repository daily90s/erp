/**
 * 약관 동의 유형
 */
export const CONSENT_TYPE = {
    TERMS: "TERMS",
    PRIVACY: "PRIVACY",
    NOTIFICATION_SMS: "NOTIFICATION_SMS",
    NOTIFICATION_EMAIL: "NOTIFICATION_EMAIL",
} as const;

export type ConsentType =
    (typeof CONSENT_TYPE)[keyof typeof CONSENT_TYPE];

/**
 * 약관 버전
 */
export const CONSENT_VERSION = {
    [CONSENT_TYPE.TERMS]: "1.0",
    [CONSENT_TYPE.PRIVACY]: "1.0",
    [CONSENT_TYPE.NOTIFICATION_SMS]: "1.0",
    [CONSENT_TYPE.NOTIFICATION_EMAIL]: "1.0",
} as const;

/**
 * 약관 명칭
 */
export const CONSENT_NAME = {
    [CONSENT_TYPE.TERMS]: "ERP 시스템 이용약관",
    [CONSENT_TYPE.PRIVACY]: "개인정보 수집 및 이용 동의",
    [CONSENT_TYPE.NOTIFICATION_SMS]: "SMS 수신 동의",
    [CONSENT_TYPE.NOTIFICATION_EMAIL]: "이메일 수신 동의",
} as const;

/**
 * 약관 필수 동의 여부
 */
export const CONSENT_REQUIRED = {
    [CONSENT_TYPE.TERMS]: true,
    [CONSENT_TYPE.PRIVACY]: true,
    [CONSENT_TYPE.NOTIFICATION_SMS]: false,
    [CONSENT_TYPE.NOTIFICATION_EMAIL]: false,
} as const;

/**
 * 약관 동의 여부
 */
export const CONSENT_AGREED = {
    YES: "Y",
    NO: "N",
} as const;

export type ConsentAgreed =
    (typeof CONSENT_AGREED)[keyof typeof CONSENT_AGREED];