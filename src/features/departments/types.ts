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
    is_system_mgr?: boolean; // ADMIN 조회 및 수정 전용
    create_dt?: string;
    update_dt?: string | null;
}

/**
 * 부서 기본 참조 조회 타입
 *
 * 다른 업무 화면에서 부서를 선택하거나
 * 참조할 때 사용하는 최소한의 부서 정보입니다.
 */
export interface DepartmentReference {
    department_id: number;
    department_code: string;
    department_name: string;
    use_yn: "Y" | "N";
}
