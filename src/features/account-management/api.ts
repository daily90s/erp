import type {
    User,
    UpdateUserRequest,
} from "@/features/users/types";

/**
 * 관리자 전용 계정 목록 조회 API
 *
 * GET /api/admin/user-accounts
 *
 * - 관리자 도구의 계정 관리 화면에서 사용
 * - 기존 사용자 정보 타입 재사용
 * - 활성 및 비활성 계정 모두 조회
 * - 사원 및 소속 부서 정보 포함
 * - 마지막 로그인 일시 포함
 * - 캐시를 사용하지 않고 최신 계정 정보 조회
 *
 * @returns 사용자 계정 목록
 */
export async function getAdminUserAccountsApi(): Promise<User[]> {

    const response = await fetch(
        "/api/admin/user-accounts",
        {
            method: "GET",
            cache: "no-store",
        }
    );

    const result = await response.json().catch(() => null);

    /**
     * API 응답 검증
     *
     * - HTTP 오류 확인
     * - API 처리 성공 여부 확인
     * - 사용자 목록 데이터 타입 확인
     */
    if (
        !response.ok ||
        !result?.success ||
        !Array.isArray(result.data)
    ) {
        throw new Error(
            result?.message ||
            "계정 목록 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 관리자 전용 계정 활성화 및 비활성화 API
 *
 * PUT /api/admin/user-accounts/{id}/activation
 *
 * - 선택한 사용자 계정의 활성 상태 변경
 * - 기존 사용자 수정 요청 타입 재사용
 * - 로그인 ID 및 기타 사용자 정보 변경 불가
 * - 관리자 권한 및 대상 계정 보호 정책은 서버에서 검증
 * - 비활성화 시 기존 사용자 인증 무효화
 *
 * 상태 변경 성공 후에는 계정 목록을 다시 조회하여
 * 최신 사용자 정보를 화면에 반영한다.
 *
 * @param userId - 상태를 변경할 사용자 ID
 * @param data - 계정 활성화 여부
 */
export async function updateAdminUserAccountActivationApi(
    userId: number,
    data: UpdateUserRequest
): Promise<void> {

    /**
     * 관리자 전용 계정 상태 변경 요청
     */
    const response = await fetch(
        `/api/admin/user-accounts/${userId}/activation`,
        {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(data),
        }
    );

    const result = await response.json().catch(() => null);

    /**
     * API 응답 검증
     *
     * - 인증 및 권한 오류
     * - 자신의 계정 비활성화 제한
     * - 마지막 관리자 계정 보호
     * - 동시 요청에 따른 상태 변경 충돌
     * - 기타 서버 처리 오류
     *
     * 서버에서 반환한 오류 메시지를
     * 호출한 화면에서 사용자에게 표시한다.
     */
    if (!response.ok || !result?.success) {
        throw new Error(
            result?.message ||
            "계정 상태 변경에 실패했습니다."
        );
    }
}