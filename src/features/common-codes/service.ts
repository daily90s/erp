import {
    prisma,
} from "@/lib/database/prisma";

import type {
    Prisma,
} from "@/generated/prisma/client";

import {
    lockAdminRole,
} from "@/lib/database/db-lock";

import {
    getEffectivePermissions,
} from "@/features/permissions/effective/service";

import {
    COMMON_CODE_PERMISSIONS,
    isBuiltinCode,
    isProtectedGroup,
} from "./policy";

import {
    COMMON_CODE_SEEDS,
} from "./constants";

import type {
    CodeInput,
    CommonCodeGroup,
    GroupInput,
} from "./types";

import {
    CommonCodeError,
} from "./validation";

import { withServiceLogging } from "@/lib/logging/service-logger";

/**
 * 인증된 공통코드 관리 요청의 실행 사용자
 *
 * userId는 접근 권한 확인에, employeeId는 감사 컬럼 기록에 사용합니다.
 */
type Actor = {
    userId: number;
    employeeId: number;
};

/**
 * 업무 코드 목록을 일괄 조회한다. 일반 사용자는 내장 코드와 표시 정보만 조회할 수 있다.
 */
async function getCommonCodes(
    management = false
): Promise<CommonCodeGroup[]> {

    // 관리 화면에서는 사용자 정의 그룹까지 조회합니다.
    // 일반 업무 화면은 업무에 등록된 내장 그룹만 조회합니다.
    const rows = await prisma.code_groups.findMany({
        where: management ? undefined : {
            group_code: {
                in: COMMON_CODE_SEEDS.map(group => group.code)
            }
        },
        orderBy: { group_code: "asc" },
        select: {
            code_group_id: true,
            group_code: true,
            group_name: true,
            use_yn: true,
            remark: true,
            codes: {
                orderBy: [
                    { sort_order: "asc" },
                    { code: "asc" },
                ],
                select: {
                    code_id: true,
                    code: true,
                    code_name: true,
                    sort_order: true,
                    use_yn: true,
                    remark: true,
                },
            },
        },
    });

    // 일반 조회 응답에서는 관리 비고와 미연동 상세코드를 제외합니다.
    return rows.map(group => ({
        ...group,
        remark: management ? group.remark : undefined,
        protected: isProtectedGroup(group.group_code),
        codes: group.codes
            .filter(code =>
                management || isBuiltinCode(group.group_code, code.code)
            )
            .map(code => ({
                ...code,
                remark: management ? code.remark : undefined,
            })),
    }));
}

/**
 * 저장 요청의 그룹/코드 조합을 한 번에 검증한다.
 * 호출자의 저장 트랜잭션에서 실행하여 DB 미등록값 및 비활성값을 차단한다.
 * 내장 키 검증과 DB 검증을 모두 통과해야 하며, 화면 fallback과 구분한다.
 * @param db 기존 업무 트랜잭션
 * @param pairs 검사할 그룹과 코드 목록
 */
async function areActiveBuiltinCodes(
    db: Prisma.TransactionClient,
    pairs: readonly (readonly [string, string])[]
): Promise<boolean> {

    // 소스에 정의되지 않은 코드값은 DB 조회 전에 거절합니다.
    if (!pairs.every(([group, code]) => isBuiltinCode(group, code))) {
        return false;
    }
    if (!pairs.length) {
        return true;
    }

    // 활성 그룹 및 활성 상세코드만 일괄 조회합니다.
    const groups = await db.code_groups.findMany({
        where: {
            group_code: {
                in: [...new Set(pairs.map(pair => pair[0]))]
            },
            use_yn: "Y"
        },
        select: {
            group_code: true,
            codes: {
                where: {
                    use_yn: "Y"
                },
                select: {
                    code: true
                }
            }
        },
    });

    // 그룹과 코드의 조합으로 조회된 유효 코드 목록 구성
    const keys = new Set(
        groups.flatMap(group =>
            group.codes.map(code => group.group_code + ":" + code.code)
        )
    );

    // 요청한 모든 코드가 활성 상태인 경우에만 허용
    return pairs.every(([group, code]) => keys.has(group + ":" + code));
}

/**
 * 관리자 권한 변경과 코드 변경을 직렬화하고 트랜잭션 내부에서 최신 권한을 검사한다.
 */
async function mutate<T>(
    actor: Actor,
    permission: string,
    operation: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {

    return prisma.$transaction(async tx => {

        // 기존 권한 관리 트랜잭션과 동일한 ADMIN 잠금 적용
        await lockAdminRole(tx);

        // 사용자 활성 상태 및 연결 사원 정보 재확인
        const user = await tx.users.findUnique({
            where: {
                user_id: actor.userId
            },
            select: {
                is_active: true,
                employee_id: true
            }
        });

        // 저장 시점의 유효 권한을 다시 확인
        const permissions = await getEffectivePermissions(actor.userId, tx);

        if (
            !user?.is_active ||
            user.employee_id !== actor.employeeId ||
            !permissions.canAccessSystemManagement ||
            !permissions.permissions.includes(permission)
        ) {
            throw new CommonCodeError(
                403,
                "공통코드 관리 권한이 없습니다."
            );
        }

        // 인증 및 권한 검증을 통과한 경우에만 저장 작업 실행
        return operation(tx);
    });
}

/**
 * 그룹은 신규 사용자 정의 그룹만 등록한다. 내장 그룹은 초기화 스크립트에서만 생성한다.
 */
function createCodeGroup(
    actor: Actor,
    input: GroupInput
) {

    return mutate(actor, COMMON_CODE_PERMISSIONS.CREATE, async tx => {
        if (isProtectedGroup(input.group_code)) {
            throw new CommonCodeError(
                409,
                "내장 그룹은 초기화 스크립트에서 등록합니다."
            );
        }
        return tx.code_groups.create({
            data: {
                ...input,
                create_user: actor.employeeId
            }
        });
    });
}

/**
 * 식별키 변경은 금지하며 내장 그룹은 사용 중지할 수 없다.
 */
function updateCodeGroup(
    actor: Actor,
    id: number,
    input: GroupInput
) {

    return mutate(actor, COMMON_CODE_PERMISSIONS.UPDATE, async tx => {
        const group = await tx.code_groups.findUnique({
            where: {
                code_group_id: id
            }
        });
        if (!group) {
            throw new CommonCodeError(
                404,
                "코드 그룹을 찾을 수 없습니다."
            );
        }
        if (
            group.group_code !== input.group_code ||
            (isProtectedGroup(group.group_code) &&
            input.use_yn !== "Y")
        ) {
            throw new CommonCodeError(
                409,
                "그룹 코드 변경 또는 내장 그룹 사용 중지는 허용되지 않습니다."
            );
        }

        // 그룹 식별값은 유지하고 변경 가능한 속성과 감사 정보만 저장
        return tx.code_groups.update({
            where: {
                code_group_id: id
            },
            data: {
                group_name: input.group_name,
                use_yn: input.use_yn,
                remark: input.remark,
                update_user: actor.employeeId,
                update_dt: new Date()
            }
        });
    });
}

/**
 * 하위 코드가 없는 사용자 정의 그룹만 삭제한다.
 */
function deleteCodeGroup(
    actor: Actor,
    id: number
) {

    return mutate(actor, COMMON_CODE_PERMISSIONS.DELETE, async tx => {
        const group = await tx.code_groups.findUnique({
            where: {
                code_group_id: id
            },
            select: {
                group_code: true,
                _count: {
                    select: {
                        codes: true
                    }
                }
            }
        });
        if (!group) {
            throw new CommonCodeError(
                404,
                "코드 그룹을 찾을 수 없습니다."
            );
        }
        if (isProtectedGroup(group.group_code) || group._count.codes) {
            throw new CommonCodeError(
                409,
                "내장 그룹 또는 상세코드가 있는 그룹은 삭제할 수 없습니다."
            );
        }
        await tx.code_groups.delete({ where: { code_group_id: id } });
    });
}

/**
 * 코드 등록은 미연동 사용자 정의 그룹에서만 허용한다.
 */
function createCommonCode(
    actor: Actor,
    input: CodeInput
) {

    return mutate(actor, COMMON_CODE_PERMISSIONS.CREATE, async tx => {
        const group = await tx.code_groups.findUnique({
            where: {
                code_group_id: input.code_group_id
            }
        });
        if (!group) {
            throw new CommonCodeError(
                404,
                "코드 그룹을 찾을 수 없습니다."
            );
        }
        if (isProtectedGroup(group.group_code)) {
            throw new CommonCodeError(
                409,
                "내장 그룹의 코드는 업무 개발 후 등록합니다."
            );
        }
        if (group.use_yn !== "Y") {
            throw new CommonCodeError(
                409,
                "사용 중인 그룹에만 등록할 수 있습니다."
            );
        }
        return tx.codes.create({
            data: {
                ...input,
                create_user: actor.employeeId
            }
        });
    });
}

/**
 * 상세코드 수정
 *
 * - 소속 그룹 및 코드 식별값 변경 금지
 * - 내장 코드는 명칭, 정렬 순서, 비고만 수정 가능
 * - 사용자 정의 코드는 사용 여부 수정 가능
 */
function updateCommonCode(
    actor: Actor,
    id: number,
    input: CodeInput
) {

    return mutate(actor, COMMON_CODE_PERMISSIONS.UPDATE, async tx => {
        const code = await tx.codes.findUnique({
            where: {
                code_id: id
            },
            include: {
                code_groups: true
            }
        });
        if (!code) {
            throw new CommonCodeError(
                404,
                "상세코드를 찾을 수 없습니다."
            );
        }
        if (
            code.code !== input.code ||
            code.code_group_id !== input.code_group_id
        ) {
            throw new CommonCodeError(
                409,
                "코드값 및 소속 그룹은 변경할 수 없습니다."
            );
        }
        if (
            isProtectedGroup(code.code_groups.group_code) &&
            input.use_yn !== "Y"
        ) {
            throw new CommonCodeError(
                409,
                "내장 코드는 사용 중지할 수 없습니다."
            );
        }

        // 코드 식별값은 유지하고 변경 가능한 속성과 감사 정보만 저장
        return tx.codes.update({
            where: {
                code_id: id
            },
            data: {
                code_name: input.code_name,
                sort_order: input.sort_order,
                use_yn: input.use_yn,
                remark: input.remark,
                update_user: actor.employeeId,
                update_dt: new Date()
            }
        });
    });
}

/**
 * 현재 업무가 사용하는 내장 그룹은 물리 삭제 금지. 미연동 사용자 정의 코드만 삭제한다.
 * 향후 신규 업무에서 코드를 참조하기 전에 내장 정책 및 삭제 검사를 등록해야 한다.
 */
function deleteCommonCode(
    actor: Actor,
    id: number
) {

    return mutate(actor, COMMON_CODE_PERMISSIONS.DELETE, async tx => {
        const code = await tx.codes.findUnique({
            where: {
                code_id: id
            },
            include: {
                code_groups: true
            }
        });
        if (!code) {
            throw new CommonCodeError(
                404,
                "상세코드를 찾을 수 없습니다."
            );
        }
        if (isProtectedGroup(code.code_groups.group_code)) {
            throw new CommonCodeError(
                409,
                "내장 코드는 삭제할 수 없습니다."
            );
        }
        await tx.codes.delete({ where: { code_id: id } });
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetCommonCodes = withServiceLogging(
    "COMMON_CODES",
    "getCommonCodes",
    getCommonCodes
);
export { tracedGetCommonCodes as getCommonCodes };

const tracedAreActiveBuiltinCodes = withServiceLogging(
    "COMMON_CODES",
    "areActiveBuiltinCodes",
    areActiveBuiltinCodes
);
export { tracedAreActiveBuiltinCodes as areActiveBuiltinCodes };

const tracedCreateCodeGroup = withServiceLogging(
    "COMMON_CODES",
    "createCodeGroup",
    createCodeGroup
);
export { tracedCreateCodeGroup as createCodeGroup };

const tracedUpdateCodeGroup = withServiceLogging(
    "COMMON_CODES",
    "updateCodeGroup",
    updateCodeGroup
);
export { tracedUpdateCodeGroup as updateCodeGroup };

const tracedDeleteCodeGroup = withServiceLogging(
    "COMMON_CODES",
    "deleteCodeGroup",
    deleteCodeGroup
);
export { tracedDeleteCodeGroup as deleteCodeGroup };

const tracedCreateCommonCode = withServiceLogging(
    "COMMON_CODES",
    "createCommonCode",
    createCommonCode
);
export { tracedCreateCommonCode as createCommonCode };

const tracedUpdateCommonCode = withServiceLogging(
    "COMMON_CODES",
    "updateCommonCode",
    updateCommonCode
);
export { tracedUpdateCommonCode as updateCommonCode };

const tracedDeleteCommonCode = withServiceLogging(
    "COMMON_CODES",
    "deleteCommonCode",
    deleteCommonCode
);
export { tracedDeleteCommonCode as deleteCommonCode };
