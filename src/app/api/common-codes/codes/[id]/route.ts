import {
    manageCodes,
} from "@/features/common-codes/api-handler";

import {
    COMMON_CODE_PERMISSIONS as P,
} from "@/features/common-codes/policy";

import {
    deleteCommonCode,
    updateCommonCode,
} from "@/features/common-codes/service";

import {
    validateCodeInput,
    validatePathId,
} from "@/features/common-codes/validation";

import { withRequestLogging } from "@/lib/logging/request-logger";

/**
 * 동적 API 경로에서 전달하는 코드 식별값
 */
type Context = {
    params: Promise<{ id: string }>;
};

/**
 * 상세코드의 표시명, 정렬 순서 및 사용 여부 수정.
 */
function handlePUT(
    request: Request,
    context: Context
) {
    // 권한 확인 후 경로 및 요청 데이터 검증, 서비스 처리
    return manageCodes(
        P.UPDATE,
        async actor => updateCommonCode(
            actor,
            validatePathId((await context.params).id),
            validateCodeInput(await request.json().catch(() => null))
        )
    );
}

/**
 * 미연동 사용자 정의 상세코드 삭제.
 */
function handleDELETE(
    _request: Request,
    context: Context
) {
    // 권한 확인 후 경로 및 요청 데이터 검증, 서비스 처리
    return manageCodes(
        P.DELETE,
        async actor => deleteCommonCode(
            actor,
            validatePathId((await context.params).id)
        )
    );
}

/** 기존 Route Handler를 공통 요청 추적 경계로 연결합니다. */
export const PUT = withRequestLogging(
    "PUT",
    "/api/common-codes/codes/[id]",
    handlePUT
);

export const DELETE = withRequestLogging(
    "DELETE",
    "/api/common-codes/codes/[id]",
    handleDELETE
);
