/**
 * 부서 정보 타입
 *
 * departments 테이블에서
 * 화면에 사용하는 부서 정보의 구조를 정의합니다.
 */
export interface Department {
    department_id: number;    // 부서 ID (PK)
    department_code: string;  // 부서 코드
    department_name: string;  // 부서명
    use_yn: "Y" | "N";        // 사용 여부
    create_dt?: string;
    update_dt?: string | null;
}