import {
    manageCodes,
} from "@/features/common-codes/api-handler";

import {
    COMMON_CODE_PERMISSIONS as P,
} from "@/features/common-codes/policy";

import {
    createCommonCode,
} from "@/features/common-codes/service";

import {
    validateCodeInput,
} from "@/features/common-codes/validation";

import { withRequestLogging } from "@/lib/logging/request-logger";

/**
 * 사용자 정의 상세코드 등록.
 */
function handlePOST(
    request: Request
) {
    // 권한 확인 후 경로 및 요청 데이터 검증, 서비스 처리
    return manageCodes(
        P.CREATE,
        async actor => createCommonCode(
            actor,
            validateCodeInput(await request.json().catch(() => null))
        )
    );
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const POST = withRequestLogging(
    "POST",
    "/api/common-codes/codes",
    handlePOST
);
