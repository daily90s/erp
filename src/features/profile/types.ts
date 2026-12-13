import type {
    EmployeeBasicInfoInput,
} from "@/lib/validation";

/**
 * 내 정보 조회 응답 데이터
 *
 * - 현재 로그인한 사용자의 사원 정보
 * - 소속 부서 정보
 * - 개인 이메일 및 주소 정보
 * - 로그인 ID 및 비밀번호 정보 제외
 *
 * 사원 관리에서 등록된 정보는 조회만 허용하며,
 * 개인 이메일 및 주소 정보만 직접 수정할 수 있습니다.
 */
export interface Profile {

    /**
     * 사번
     */
    employeeNumber: string;

    /**
     * 사원명
     */
    employeeName: string;

    /**
     * 소속 부서명
     */
    departmentName: string;

    /**
     * 입사일
     *
     * - YYYY-MM-DD 형식
     */
    hireDate: string;

    /**
     * 재직 상태
     */
    employmentStatus: string;

    /**
     * 생년월일
     *
     * - YYYY-MM-DD 형식
     * - 미등록 시 null
     */
    birthDate: string | null;

    /**
     * 휴대전화 번호
     *
     * - 사원 관리에서 등록한 휴대전화 번호 사용
     * - 미등록 시 null
     */
    mobilePhone: string | null;

    /**
     * 개인 이메일
     *
     * - 미등록 시 null
     */
    personalEmail: string | null;

    /**
     * 우편번호
     *
     * - 미등록 시 null
     */
    postalCode: string | null;

    /**
     * 기본 주소
     *
     * - 미등록 시 null
     */
    address: string | null;

    /**
     * 상세 주소
     *
     * - 미등록 시 null
     */
    addressDetail: string | null;
}

/**
 * 내 정보 수정 요청 데이터
 *
 * - 공통 사원 기본정보 입력 타입 재사용
 * - 개인 이메일 및 주소만 수정 허용
 * - 회원가입과 동일한 개인정보 검증 정책 적용
 * - 사용자 ID 및 사원 ID는 요청 데이터에서 받지 않음
 */
export type UpdateProfileInput = EmployeeBasicInfoInput;