import {
    CONSENT_TYPE,
    CONSENT_VERSION,
    CONSENT_REQUIRED,
    type ConsentType,
} from "./constants";

/**
 * 약관 동의 요청 타입
 */
export interface ConsentInput {
    consentType: ConsentType;
    consentVersion: string;
    agreed: boolean;
}

/**
 * 약관 동의 검증 결과 타입
 */
export interface ValidatedConsents {
    consents: ConsentInput[];
}

/**
 * 약관 동의 검증
 *
 * - 약관 동의 데이터 형식 검증
 * - 약관 유형 유효성 검사
 * - 중복 약관 유형 검증
 * - 현재 약관 버전 검증
 * - 약관 유형 누락 검증
 * - 필수 약관 동의 여부 검증
 * - 검증된 약관 동의 정보 반환
 *
 * @param consents 약관 동의 요청 정보
 */
export function validateConsents(
    consents: unknown
): ValidatedConsents {

    /**
     * 약관 동의 데이터 형식 검증
     */
    if (
        !Array.isArray(consents) ||
        consents.length !== Object.values(CONSENT_TYPE).length
    ) {
        throw new Error(
            "약관 동의 정보가 올바르지 않습니다."
        );
    }

    /**
     * 검증된 약관 동의 정보
     */
    const consentMap =
        new Map<ConsentType, ConsentInput>();

    /**
     * 약관별 유효성 검사
     */
    for (const consent of consents) {

        /**
         * 약관 동의 정보 타입 검증
         */
        if (
            !consent ||
            typeof consent !== "object" ||
            typeof consent.consentType !== "string" ||
            typeof consent.consentVersion !== "string" ||
            typeof consent.agreed !== "boolean"
        ) {
            throw new Error(
                "약관 동의 정보 형식이 올바르지 않습니다."
            );
        }

        /**
         * 약관 유형 검증
         */
        if (
            !Object.hasOwn(
                CONSENT_VERSION,
                consent.consentType
            )
        ) {
            throw new Error(
                "유효하지 않은 약관 유형입니다."
            );
        }

        const consentType =
            consent.consentType as ConsentType;

        /**
         * 약관 유형 중복 검증
         */
        if (consentMap.has(consentType)) {
            throw new Error(
                "중복된 약관 동의 정보가 존재합니다."
            );
        }

        /**
         * 현재 약관 버전 검증
         */
        if (
            consent.consentVersion !==
            CONSENT_VERSION[consentType]
        ) {
            throw new Error(
                "약관 버전이 변경되었습니다. 화면을 새로고침해 주세요."
            );
        }

        /**
         * 검증된 약관 동의 정보 저장
         */
        consentMap.set(consentType, {
            consentType,
            consentVersion: CONSENT_VERSION[consentType],
            agreed: consent.agreed,
        });
    }

    /**
     * 약관 유형 누락 검증
     */
    for (const consentType of Object.values(CONSENT_TYPE)) {
        if (!consentMap.has(consentType)) {
            throw new Error(
                "누락된 약관 동의 정보가 존재합니다."
            );
        }
    }

    /**
     * 필수 약관 동의 여부 검증
     *
     * - ERP 시스템 이용약관
     * - 개인정보 수집 및 이용 동의
     *
     * CONSENT_REQUIRED에 정의된 필수 약관을 기준으로 검증
     */
    for (const consentType of Object.values(CONSENT_TYPE)) {
        if (
            CONSENT_REQUIRED[consentType] &&
            consentMap.get(consentType)?.agreed !== true
        ) {
            throw new Error(
                "필수 약관에 모두 동의해 주세요."
            );
        }
    }

    /**
     * 약관 동의 검증 결과 반환
     *
     * - 필수 약관 동의 정보
     * - SMS 수신 동의 정보
     * - 이메일 수신 동의 정보
     */
    return {
        consents: Array.from(consentMap.values()),
    };
}