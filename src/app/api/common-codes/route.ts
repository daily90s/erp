import {
    getAuthenticatedUser,
} from "@/lib/auth/api-auth";

import {
    getCommonCodes,
} from "@/features/common-codes/service";

import {
    codeError,
    codeResponse,
} from "@/features/common-codes/api-handler";

import {
    CommonCodeError,
} from "@/features/common-codes/validation";

/**
 * 로그인 사용자의 업무용 공통 코드 일괄 조회. 사용자 정의 그룹과 관리 비고는 제외한다.
 */
export async function GET() {
    try {
        if (!await getAuthenticatedUser()) {
            throw new CommonCodeError(
                401,
                "로그인이 필요합니다."
            );
        }
        return codeResponse(await getCommonCodes());
    } catch (error) {
        return codeError(error);
    }
}
