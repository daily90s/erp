import type {
    Department,
    DepartmentReference,
} from "@/features/departments/types";

import { createApiError } from "@/lib/api-error";

/**
 * 부서 목록 조회 API
 *
 * @param keyword - 부서 코드 또는 부서명 검색어
 * @returns 부서 목록 조회 결과
 */
export async function getDepartmentsApi(
    keyword: string = ""
): Promise<Department[]> {
    const params = new URLSearchParams();

    // 검색어가 존재하는 경우 검색 조건 추가
    if (keyword.trim()) {
        params.set("keyword", keyword.trim());
    }

    const queryString = params.toString();

    // 검색 조건에 따른 요청 URL 생성
    const url = queryString
        ? `/api/departments?${queryString}`
        : "/api/departments";

    const response = await fetch(url);

    if (!response.ok) {
        throw await createApiError(
            response,
            "부서 목록 조회에 실패했습니다."
        );
    }

    const result = await response.json();

    return result.data;
}

/**
 * 부서 기본 참조 조회 API
 *
 * GET /api/departments?mode=reference
 *
 * 부서 관리 메뉴 접근 권한과 별개로
 * 다른 업무 화면에서 필요한 기본 부서 정보를 조회합니다.
 *
 * @returns 부서 기본 참조 정보 목록
 */
export async function getDepartmentReferencesApi():
    Promise<DepartmentReference[]> {

    // 부서 기본 참조 조회 요청
    const response = await fetch(
        "/api/departments?mode=reference"
    );

    // HTTP 응답 오류 처리
    if (!response.ok) {
        throw await createApiError(
            response,
            "부서 참조 정보 조회에 실패했습니다."
        );
    }

    // 서버 응답 데이터 변환
    const result = await response.json();

    // API 처리 결과 확인
    if (!result.success) {
        throw new Error(
            result.message ||
            "부서 참조 정보 조회에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 부서 등록 API 호출
 *
 * @param departmentCode - 등록할 부서 코드
 * @param departmentName - 등록할 부서명
 * @param useYn - 부서 사용 여부 (Y: 사용, N: 미사용)
 * @returns 등록 API 응답 데이터
 */
export async function createDepartmentApi(
    departmentCode: string,
    departmentName: string,
    useYn: "Y" | "N"
) {
    const response = await fetch("/api/departments", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            department_code: departmentCode,
            department_name: departmentName,
            use_yn: useYn,
        }),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        if (!response.ok) {
            throw await createApiError(response, "부서 등록 실패");
        }

        throw new Error(result.message || "부서 등록 실패");
    }

    return result.data;
}

/**
 * 부서 정보 수정 API 호출
 *
 * @param departmentId - 수정할 부서 ID
 * @param departmentCode - 수정할 부서 코드
 * @param departmentName - 수정할 부서명
 * @param useYn - 부서 사용 여부 (Y: 사용, N: 미사용)
 * @returns 수정 API 응답 데이터
 */
export async function updateDepartmentApi(
    departmentId: number,
    departmentCode: string,
    departmentName: string,
    useYn: "Y" | "N",
    isSystemMgr?: boolean
) {
    const response = await fetch(`/api/departments/${departmentId}`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            department_code: departmentCode,
            department_name: departmentName,
            use_yn: useYn,
            ...(isSystemMgr !== undefined ? { is_system_mgr: isSystemMgr } : {}),
        }),
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        if (!response.ok) {
            throw await createApiError(
                response,
                "부서 수정에 실패했습니다."
            );
        }

        throw new Error(
            result.message || "부서 수정에 실패했습니다."
        );
    }

    return result.data;
}

/**
 * 부서 삭제 API 호출
 *
 * 선택한 부서 ID를 서버에 전달하여 삭제합니다.
 *
 * @param departmentId - 삭제할 부서 ID
 * @returns Promise<void>
 */
export async function deleteDepartmentApi(
    departmentId: number
): Promise<void> {
    const response = await fetch(`/api/departments/${departmentId}`, {
        method: "DELETE",
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        if (!response.ok) {
            throw await createApiError(
                response,
                "부서 삭제에 실패했습니다."
            );
        }

        throw new Error(
            result.message || "부서 삭제에 실패했습니다."
        );
    }
}
