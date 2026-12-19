/**
 * 상세 코드의 공개 조회 및 관리 화면 응답. 감사 식별값은 공개 API에서 반환하지 않는다.
 */
export interface CommonCodeItem {
    code_id: number;
    code: string;
    code_name: string;
    sort_order: number;
    use_yn: string;
    remark?: string | null;
}

/**
 * 공통코드 그룹 조회 데이터
 *
 * 그룹별 상세코드와 업무 연동 보호 여부를 함께 반환합니다.
 * 비고는 관리용 조회 응답에만 포함될 수 있습니다.
 */
export interface CommonCodeGroup {
    code_group_id: number;
    group_code: string;
    group_name: string;
    use_yn: string;
    remark?: string | null;
    // 업무 연동으로 코드 변경, 삭제, 비활성화가 제한되는 그룹 여부
    protected: boolean;
    codes: CommonCodeItem[];
}

/**
 * 코드 그룹 등록 및 수정 요청 데이터
 */
export interface GroupInput {
    group_code: string;
    group_name: string;
    use_yn: "Y" | "N";
    remark: string | null;
}

/**
 * 상세코드 등록 및 수정 요청 데이터
 */
export interface CodeInput {
    code_group_id: number;
    code: string;
    code_name: string;
    sort_order: number;
    use_yn: "Y" | "N";
    remark: string | null;
}
