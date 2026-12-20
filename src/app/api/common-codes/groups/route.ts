import {
    manageCodes,
} from "@/features/common-codes/api-handler";

import {
    COMMON_CODE_PERMISSIONS as P,
} from "@/features/common-codes/policy";

import {
    createCodeGroup,
    getCommonCodes,
} from "@/features/common-codes/service";

import {
    validateGroupInput,
} from "@/features/common-codes/validation";

import { withRequestLogging } from "@/lib/logging/request-logger";

/**
 * 관리자 그룹 및 상세코드 전체 조회.
 */
function handleGET() {
    // 관리 권한이 있는 사용자에게 전체 그룹과 상세코드 반환
    return manageCodes(P.READ, () => getCommonCodes(true));
}

/**
 * 사용자 정의 코드 그룹 등록.
 */
function handlePOST(
    request: Request
) {
    // 권한 확인 후 경로 및 요청 데이터 검증, 서비스 처리
    return manageCodes(
        P.CREATE,
        async actor => createCodeGroup(
            actor,
            validateGroupInput(await request.json().catch(() => null))
        )
    );
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const GET = withRequestLogging(
    "GET",
    "/api/common-codes/groups",
    handleGET
);

export const POST = withRequestLogging(
    "POST",
    "/api/common-codes/groups",
    handlePOST
);
