import type { UserAccount } from "@/features/account-management/types";
import type { UpdateUserRequest } from "@/features/users/types";

/**
 * 관리자 전용 계정 목록 조회 API
 *
 * GET /api/admin/user-accounts
 *
 * - 관리자 도구의 계정 관리 화면에서 사용
 * - 계정 관리 전용 사용자 정보 타입 사용
 * - 활성 및 비활성 계정 모두 조회
 * - 사원 및 소속 부서 정보 포함
 * - 시스템 ADMIN 보호 여부 포함
 * - 마지막 로그인 일시 포함
 * - 로그인 실패 횟수 및 마지막 실패 일시 포함
 * - 계정 잠금 여부, 시작 일시 및 만료 일시 포함
 * - 현재 유효한 계정 잠금 상태 포함
 * - 캐시를 사용하지 않고 최신 계정 정보 조회
 *
 * @returns 사용자 계정 목록
 */
export async function getAdminUserAccountsApi(): Promise<UserAccount[]> {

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

/**
 * 관리자 전용 계정 잠금 해제 API
 *
 * PUT /api/admin/user-accounts/{id}/unlock
 *
 * - 선택한 사용자 계정의 잠금 상태 해제
 * - 영구 잠금 및 유효한 일시적 잠금 해제 가능
 * - 활성 및 비활성 계정 모두 잠금 해제 가능
 * - 관리자 권한 및 대상 계정 보호 정책은 서버에서 검증
 * - 이미 해제되었거나 만료된 잠금은 변경하지 않음
 * - 기존 계정 활성 상태 및 인증 버전 유지
 * - 마지막 로그인 실패 일시 유지
 * - 기존 로그인 세션 무효화 및 권한 변경 이벤트 없음
 *
 * 잠금 해제에 필요한 사용자 ID는 URL로 전달하며,
 * 별도의 요청 본문은 사용하지 않는다.
 *
 * 잠금 해제 성공 후에는 계정 목록을 다시 조회하여
 * 최신 사용자 정보를 화면에 반영한다.
 *
 * @param userId - 잠금을 해제할 사용자 ID
 */
export async function unlockAdminUserAccountApi(
    userId: number
): Promise<void> {

    /**
     * 관리자 전용 계정 잠금 해제 요청
     *
     * - PUT 메서드 사용
     * - 동일 출처 인증 쿠키 전달
     * - 요청 본문 사용하지 않음
     * - Content-Type 헤더 지정하지 않음
     *
     * 잠금 해제에 필요한 데이터는 서버에서
     * 정해진 정책에 따라 처리한다.
     *
     * 클라이언트에서 로그인 실패 횟수나
     * 잠금 상태를 직접 전달하지 않는다.
     */
    const response = await fetch(
        `/api/admin/user-accounts/${userId}/unlock`,
        {
            method: "PUT",
            credentials: "same-origin",
        }
    );

    const result = await response.json().catch(() => null);

    /**
     * API 응답 검증
     *
     * - 잘못된 잠금 해제 요청
     * - 인증 및 권한 오류
     * - 시스템 ADMIN 계정 보호
     * - 존재하지 않는 사용자 계정
     * - 이미 해제되었거나 만료된 잠금
     * - 기타 서버 처리 오류
     *
     * HTTP 요청과 API 처리가 모두 성공한 경우에만
     * 잠금 해제 성공으로 처리한다.
     *
     * 서버에서 반환한 오류 메시지를
     * 호출한 화면에서 사용자에게 표시한다.
     */
    if (!response.ok || result?.success !== true) {
        throw new Error(
            result?.message ||
            "계정 잠금 해제에 실패했습니다."
        );
    }
}

/**
 * 사용자 비밀번호 초기화 API
 *
 * PUT /api/admin/user-accounts/{id}/password-reset
 *
 * - 선택한 사용자 계정의 비밀번호 초기화
 * - 최초 로그인 비밀번호와 동일한 초기 비밀번호 적용
 * - 다음 로그인 시 비밀번호 강제 변경
 * - 기존 로그인 세션 무효화
 * - 관리자 권한 및 대상 계정 보호 정책은 서버에서 검증
 * - 기존 계정 활성 상태 및 잠금 상태 유지
 *
 * 초기화 대상 사용자 ID는 URL로 전달하며,
 * 별도의 요청 본문은 사용하지 않는다.
 *
 * @param userId - 비밀번호를 초기화할 사용자 ID
 */
export async function resetAdminUserPasswordApi(
    userId: number
): Promise<void> {

    const response = await fetch(
        `/api/admin/user-accounts/${userId}/password-reset`,
        {
            method: "PUT",
            credentials: "same-origin",
        }
    );

    const result = await response.json().catch(() => null);

    /**
     * HTTP 응답 및 API 처리 결과 검증
     *
     * 서버에서 반환한 오류 메시지는
     * 호출한 화면에서 사용자에게 표시한다.
     */
    if (!response.ok || result?.success !== true) {
        throw new Error(
            result?.message ||
            "비밀번호 초기화에 실패했습니다."
        );
    }
}