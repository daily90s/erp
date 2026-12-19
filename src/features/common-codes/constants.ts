/**
 * 업무 저장 코드의 식별값은 변경하지 않는다. 표시명은 공통코드 DB에서 조회한다.
 */
export const EMPLOYMENT_STATUS = {
    EMPLOYED: "EMPLOYED",
    ON_LEAVE: "ON_LEAVE",
    RESIGNED: "RESIGNED",
} as const;

/**
 * 기존 한글 데이터 전환용 매핑. 신규 입력에서는 영문 코드만 허용한다.
 */
export const LEGACY_EMPLOYMENT_STATUS = {
    재직: EMPLOYMENT_STATUS.EMPLOYED,
    휴직: EMPLOYMENT_STATUS.ON_LEAVE,
    퇴사: EMPLOYMENT_STATUS.RESIGNED,
} as const;

/**
 * 공통코드 DB 초기 등록 데이터
 *
 * 업무 코드 식별값과 기본 표시 명칭을 정의합니다.
 * 현재 업무에서 사용하거나 향후 연동할 내장 코드의 목록이며
 * 그룹과 코드 식별값은 관리 화면에서 변경하지 않습니다.
 */
export const COMMON_CODE_SEEDS = [
    {
        code: "EMPLOYMENT_STATUS",
        name: "재직 상태",
        items: [
            ["EMPLOYED", "재직"],
            ["ON_LEAVE", "휴직"],
            ["RESIGNED", "퇴사"],
        ],
    },
    {
        code: "SCHEDULE_TYPE",
        name: "일정 구분",
        items: [
            ["PERSONAL", "개인 일정"],
            ["DEPARTMENT", "부서 일정"],
            ["COMPANY", "전사 일정"],
        ],
    },
    {
        code: "SCHEDULE_COLOR",
        name: "일정 색상",
        items: [
            ["BLUE", "파란색"],
            ["GREEN", "초록색"],
            ["PURPLE", "보라색"],
            ["ORANGE", "주황색"],
            ["PINK", "분홍색"],
            ["GRAY", "회색"],
        ],
    },
    {
        code: "SCHEDULE_RECURRENCE_FREQUENCY",
        name: "반복 주기",
        items: [
            ["DAILY", "매일"],
            ["WEEKLY", "매주"],
            ["MONTHLY", "매월"],
            ["YEARLY", "매년"],
        ],
    },
    {
        code: "SCHEDULE_RECURRENCE_WEEKDAY",
        name: "반복 요일",
        items: [
            ["MO", "월"],
            ["TU", "화"],
            ["WE", "수"],
            ["TH", "목"],
            ["FR", "금"],
            ["SA", "토"],
            ["SU", "일"],
        ],
    },
    {
        code: "SCHEDULE_RECURRENCE_END_TYPE",
        name: "반복 종료 방식",
        items: [
            ["NEVER", "종료 없음"],
            ["UNTIL", "종료일 지정"],
            ["COUNT", "반복 횟수 지정"],
        ],
    },
    {
        code: "SCHEDULE_ATTENDEE_STATUS",
        name: "일정 참석 상태",
        items: [
            ["PENDING", "미응답"],
            ["ACCEPTED", "참석"],
            ["DECLINED", "불참"],
        ],
    },
    {
        code: "NOTIFICATION_TYPE",
        name: "알림 구분",
        items: [
            ["SYSTEM", "시스템 알림"],
            ["SCHEDULE_INVITATION", "일정 참석 요청"],
            ["SCHEDULE_UPDATED", "일정 변경"],
            ["SCHEDULE_DELETED", "일정 삭제"],
            ["SCHEDULE_REMINDER", "일정 시작 알림"],
        ],
    },
    {
        code: "NOTIFICATION_SOURCE_TYPE",
        name: "알림 원본 업무 구분",
        items: [
            ["SCHEDULE", "일정 관리"],
        ],
    },
    {
        code: "NOTIFICATION_JOB_TYPE",
        name: "예약 알림 작업 유형",
        items: [
            ["SCHEDULE_REMINDER", "일정 시작 알림"],
        ],
    },
    {
        code: "NOTIFICATION_JOB_STATUS",
        name: "예약 알림 작업 상태",
        items: [
            ["PENDING", "발송 대기"],
            ["PROCESSING", "처리 중"],
            ["SENT", "발송 완료"],
            ["CANCELLED", "발송 취소"],
            ["FAILED", "발송 실패"],
        ],
    },
    {
        code: "SCHEDULE_EXCEPTION_TYPE",
        name: "반복 일정 예외 구분",
        items: [
            ["MODIFIED", "수정"],
            ["CANCELLED", "취소"],
        ],
    },
    {
        code: "PERMISSION_SECURITY_LEVEL",
        name: "권한 보안 수준",
        items: [
            ["GENERAL", "일반"],
            ["PERSONAL", "개인정보"],
            ["RESTRICTED", "제한"],
        ],
    },
    {
        code: "IDENTITY_VERIFICATION_PURPOSE",
        name: "본인인증 목적",
        items: [
            ["REGISTER", "회원가입"],
            ["PASSWORD_RESET", "비밀번호 재설정"],
        ],
    },
    {
        code: "IDENTITY_VERIFICATION_STATUS",
        name: "본인인증 상태",
        items: [
            ["READY", "인증 대기"],
            ["VERIFIED", "인증 완료"],
            ["USED", "사용 완료"],
            ["EXPIRED", "만료"],
        ],
    },
    {
        code: "CONSENT_TYPE",
        name: "약관 동의 유형",
        items: [
            ["TERMS", "ERP 시스템 이용약관"],
            ["PRIVACY", "개인정보 수집 및 이용 동의"],
            ["NOTIFICATION_SMS", "SMS 수신 동의"],
            ["NOTIFICATION_EMAIL", "이메일 수신 동의"],
        ],
    },
] as const;

/**
 * 프로그램에 정의된 내장 공통코드 그룹 식별값
 */
export type BuiltinCodeGroup = typeof COMMON_CODE_SEEDS[number]["code"];

/**
 * DB 장애 시 화면 표시만 위한 초기 명칭. 쓰기 검증의 우회 수단으로 사용하지 않는다.
 */
export function getDefaultCodeLabel(
    group: string,
    code: string
): string {
    const definition = COMMON_CODE_SEEDS.find(item => item.code === group);
    return definition?.items.find(item => item[0] === code)?.[1] ?? code;
}
