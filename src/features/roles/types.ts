/**
 * 권한 정보
 */
export interface Role {
    role_id: number;
    role_code: string;
    role_name: string;
    create_dt: string;
    update_dt: string | null;
}

/**
 * 권한 등록 요청
 */
export interface CreateRoleRequest {
    role_code: string;
    role_name: string;
}

/**
 * 권한 수정 요청
 */
export type UpdateRoleRequest = CreateRoleRequest;