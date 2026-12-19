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

/**
 * 사용자 정의 상세코드 등록.
 */
export function POST(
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
