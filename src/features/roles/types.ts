/**
 * 권한 정보
 */
export interface Role {
    role_id: number;
    role_code: string;
    role_name: string;
    role_description: string | null;
    is_system: boolean;
    use_yn: string;
    create_dt: string;
    update_dt: string | null;
}

/**
 * 권한 등록 요청
 */
export interface CreateRoleRequest {
    role_code: string;
    role_name: string;
    role_description?: string | null;
    use_yn?: "Y" | "N";
}

/**
 * 권한 수정 요청
 */
export interface UpdateRoleRequest {
    role_code: string;
    role_name: string;
    role_description?: string | null;
    use_yn?: "Y" | "N";
}

/**
 * 권한 상속 목록 정보
 *
 * 상속 가능 권한 및 현재 상속 권한
 * 목록에서 공통으로 사용
 */
export interface RoleInheritance {
    role_id: number;
    role_code: string;
    role_name: string;
    use_yn: string;
}

/**
 * 권한 상속 목록 조회 응답
 */
export interface RoleInheritanceResponse {
    available_roles: RoleInheritance[];
    inherited_roles: RoleInheritance[];
}

/**
 * 권한 상속 일괄 저장 요청
 */
export interface SaveRoleInheritancesRequest {
    original_role_ids: number[];
    target_role_ids: number[];
}