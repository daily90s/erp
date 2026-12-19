import {
    manageCodes,
} from "@/features/common-codes/api-handler";

import {
    COMMON_CODE_PERMISSIONS as P,
} from "@/features/common-codes/policy";

import {
    deleteCodeGroup,
    updateCodeGroup,
} from "@/features/common-codes/service";

import {
    validateGroupInput,
    validatePathId,
} from "@/features/common-codes/validation";

/**
 * 동적 API 경로에서 전달하는 코드 식별값
 */
type Context = {
    params: Promise<{ id: string }>;
};

/**
 * 그룹의 명칭, 사용 여부 및 비고 수정.
 */
export function PUT(
    request: Request,
    context: Context
) {
    // 권한 확인 후 경로 및 요청 데이터 검증, 서비스 처리
    return manageCodes(
        P.UPDATE,
        async actor => updateCodeGroup(
            actor,
            validatePathId((await context.params).id),
            validateGroupInput(await request.json().catch(() => null))
        )
    );
}

/**
 * 상세코드가 없는 사용자 정의 그룹 삭제
 */
export function DELETE(
    _request: Request,
    context: Context
) {
    // 권한 확인 후 경로 및 요청 데이터 검증, 서비스 처리
    return manageCodes(
        P.DELETE,
        async actor => deleteCodeGroup(
            actor,
            validatePathId((await context.params).id)
        )
    );
}
