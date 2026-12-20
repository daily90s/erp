import { incrementAuthCacheVersionForUser } from "@/lib/redis/cache-version";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";
import { getSystemManagementAccess } from "@/lib/permissions/system-management-policy";
import { getEffectivePermissions } from "@/features/permissions/effective/service";
import { publishPermissionChangedEvent } from "@/lib/events/event-bus";

import { withServiceLogging } from "@/lib/logging/service-logger";

export class DepartmentServiceError extends Error {
    constructor(public readonly code: string, public readonly status: number, message: string) {
        super(message);
        this.name = "DepartmentServiceError";
    }
}

/**
 * 부서 목록 조건 조회
 *
 * 부서 코드 또는 부서명에 검색어가 포함된 부서를 조회합니다.
 * 검색어가 없으면 전체 부서를 조회합니다.
 *
 * @param keyword - 부서 코드 또는 부서명 검색어
 * @returns 부서 목록
 */
async function getDepartments(keyword: string = "") {
    return prisma.departments.findMany({
        // 부서 코드 또는 부서명 검색 조건
        where: keyword
            ? {
                OR: [
                    {
                        department_code: {
                            contains: keyword,
                        },
                    },
                    {
                        department_name: {
                            contains: keyword,
                        },
                    },
                ],
            }
            : undefined,

        // 부서 ID 오름차순 정렬
        orderBy: {
            department_id: "asc",
        },
    });
}

/**
 * 부서 등록
 *
 * 전달받은 부서 정보를 DB에 저장합니다.
 *
 * @param departmentCode - 등록할 부서 코드
 * @param departmentName - 등록할 부서명
 * @param useYn - 부서 사용 여부 (Y: 사용, N: 미사용)
 * @returns 등록된 부서 정보
 */
async function createDepartment(
    departmentCode: string,
    departmentName: string,
    useYn: "Y" | "N"
) {
    return prisma.departments.create({
        data: {
            department_code: departmentCode,
            department_name: departmentName,
            is_system_mgr: false,
            use_yn: useYn,
        },
    });
}

/**
 * 부서 정보 수정
 *
 * 부서 ID를 기준으로 기존 부서 정보를 찾아
 * 부서 코드, 부서명, 사용 여부를 수정한다.
 *
 * @param departmentId - 수정할 부서의 고유 ID (PK)
 * @param departmentCode - 변경할 부서 코드
 * @param departmentName - 변경할 부서명
 * @param useYn - 변경할 부서 사용 여부 (Y: 사용, N: 미사용)
 * @returns 수정된 부서 정보
 */
async function updateDepartment(
    departmentId: number,
    departmentCode: string,
    departmentName: string,
    useYn: "Y" | "N",
    currentUserId: number,
    isSystemMgr?: boolean
) {
    const result = await prisma.$transaction(async tx => {
        // 권한 변경과 부서 이동의 공통 잠금 순서를 유지합니다.
        await lockAdminRole(tx);
        const access = await getSystemManagementAccess(currentUserId, tx);
        const permissions = await getEffectivePermissions(currentUserId, tx);
        if (!permissions.permissions.includes("ORG_DEPARTMENT_UPDATE")) {
            throw new DepartmentServiceError("FORBIDDEN", 403, "부서 수정 권한이 없습니다.");
        }
        const current = await tx.departments.findUniqueOrThrow({ where: { department_id: departmentId } });
        if (!access.isAdmin && (isSystemMgr !== undefined || (current.is_system_mgr && current.use_yn !== useYn))) {
            throw new DepartmentServiceError("SYSTEM_MANAGEMENT_FORBIDDEN", 403, "ADMIN만 시스템 관리 권한 또는 해당 부서 상태를 변경할 수 있습니다.");
        }
        const department = await tx.departments.update({
            where: { department_id: departmentId },
            data: {
                department_code: departmentCode,
                department_name: departmentName,
                use_yn: useYn,
                ...(isSystemMgr !== undefined ? { is_system_mgr: isSystemMgr } : {}),
                update_dt: new Date(),
            },
        });
        // 부서명 및 시스템 관리 접근 상태는 사용자 정보와 유효 권한에 반영됩니다.
        const cacheChanged =
            current.department_name !== department.department_name ||
            current.use_yn !== department.use_yn ||
            current.is_system_mgr !== department.is_system_mgr;

        const affected = cacheChanged
            ? await tx.users.findMany({
                where: {
                    employees: { department_id: departmentId },
                },
                select: { user_id: true },
            })
            : [];

        // 부서 변경과 캐시 버전 증가를 같은 트랜잭션에서 처리합니다.
        if (cacheChanged) {
            await incrementAuthCacheVersionForUser(tx, currentUserId);
        }

        return { department, userIds: affected.map(user => user.user_id) };
    });
    if (result.userIds.length) await publishPermissionChangedEvent({ scope: "USERS", userIds: result.userIds });
    return result.department;
}

/** 시스템 관리 부서 삭제는 ADMIN에게만 허용합니다. */
async function deleteDepartment(departmentId: number, currentUserId: number) {
    return prisma.$transaction(async tx => {
        await lockAdminRole(tx);
        const access = await getSystemManagementAccess(currentUserId, tx);
        const permissions = await getEffectivePermissions(currentUserId, tx);
        if (!permissions.permissions.includes("ORG_DEPARTMENT_DELETE")) {
            throw new DepartmentServiceError("FORBIDDEN", 403, "부서 삭제 권한이 없습니다.");
        }
        const current = await tx.departments.findUniqueOrThrow({ where: { department_id: departmentId } });
        if (current.is_system_mgr && !access.isAdmin) {
            throw new DepartmentServiceError("SYSTEM_MANAGEMENT_FORBIDDEN", 403, "ADMIN만 시스템 관리 부서를 삭제할 수 있습니다.");
        }
        return tx.departments.delete({ where: { department_id: departmentId } });
    });
}

/**
 * 사원 관리용 부서 참조 목록 조회
 *
 * - 사원 등록 및 수정 시 소속 부서 선택에 사용
 * - 부서 관리용 전체 조회와 분리
 * - 업무에 필요한 최소 데이터만 반환
 *
 * @returns 부서 참조 목록
 */
async function getDepartmentReferences() {
    return prisma.departments.findMany({
        select: {
            department_id: true,
            department_code: true,
            department_name: true,
            use_yn: true,
        },

        orderBy: {
            department_id: "asc",
        },
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetDepartments = withServiceLogging(
    "DEPARTMENTS",
    "getDepartments",
    getDepartments
);
export { tracedGetDepartments as getDepartments };

const tracedCreateDepartment = withServiceLogging(
    "DEPARTMENTS",
    "createDepartment",
    createDepartment
);
export { tracedCreateDepartment as createDepartment };

const tracedUpdateDepartment = withServiceLogging(
    "DEPARTMENTS",
    "updateDepartment",
    updateDepartment
);
export { tracedUpdateDepartment as updateDepartment };

const tracedDeleteDepartment = withServiceLogging(
    "DEPARTMENTS",
    "deleteDepartment",
    deleteDepartment
);
export { tracedDeleteDepartment as deleteDepartment };

const tracedGetDepartmentReferences = withServiceLogging(
    "DEPARTMENTS",
    "getDepartmentReferences",
    getDepartmentReferences
);
export { tracedGetDepartmentReferences as getDepartmentReferences };
