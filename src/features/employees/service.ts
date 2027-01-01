import { incrementAuthCacheVersionForUser } from "@/lib/redis/cache-version";
import {
    areActiveBuiltinCodes,
} from "@/features/common-codes/service";
import { prisma } from "@/lib/database/prisma";
import { lockAdminRole } from "@/lib/database/db-lock";
import { getSystemManagementAccess, isSystemManagementDepartment } from "@/lib/permissions/system-management-policy";
import { getEffectivePermissions } from "@/features/permissions/effective/service";
import { publishPermissionChangedEvent } from "@/lib/events/event-bus";
import type { Prisma } from "@/generated/prisma/client";
import type { EmployeeRegistrationFilter } from "./types";

import { withServiceLogging } from "@/lib/logging/service-logger";
import {
    prepareEmployeeMessage,
    resolveEmployeeUseYn,
} from "@/lib/integration/employee-send";
import { INTERFACE_OPERATION } from "@/lib/integration/interface-codes";

export class EmployeeServiceError extends Error {
    constructor(public readonly status: number, message: string) { super(message); }
}

/**
 * 로그인 사용자 ID에 대응하는 연계 감사용 사원 ID를 조회합니다.
 *
 * 인증 정보의 users.user_id와 연계 감사 컬럼의 employees.employee_id는
 * 서로 다른 식별자입니다. 존재하지 않는 사용자는 예외로 처리합니다.
 */
async function getInterfaceActorId(
    tx: Prisma.TransactionClient,
    currentUserId: number
): Promise<number> {
    const user = await tx.users.findUniqueOrThrow({
        where: {
            user_id: currentUserId,
        },
        select: {
            employee_id: true,
        },
    });

    return user.employee_id;
}

/**
 * 수정·삭제 대상의 기존 정보 및 ADMIN 보호 여부 조회
 *
 * 비활성 ADMIN 역할도 보호 대상으로 판단합니다.
 * 이메일과 재직 상태는 연계 변경 여부를 비교하기 위해 내부 조회합니다.
 * 이 결과를 API 응답으로 직접 반환하지 않습니다.
 */
async function getEmployeeTarget(
    tx: Prisma.TransactionClient,
    employeeId: number
) {
    return tx.employees.findUniqueOrThrow({
        where: {
            employee_id: employeeId,
        },
        select: {
            employee_number: true,
            employee_name: true,
            department_id: true,
            email: true,
            employment_status: true,
            departments: {
                select: {
                    is_system_mgr: true,
                    use_yn: true,
                },
            },
            users: {
                select: {
                    user_id: true,
                    user_roles: {
                        where: {
                            roles: {
                                role_code: "ADMIN",
                                is_system: true,
                            },
                        },
                        select: {
                            role_id: true,
                        },
                    },
                },
            },
        },
    });
}

/**
 * 사원 등록·수정·삭제 공통 반환 컬럼
 *
 * - 일반 사원 정보 반환
 * - 공통 감사 메타데이터 포함
 * - 이메일, 휴대전화, 생년월일 제외
 */
const employeeMutationSelect = {
    employee_id: true,
    employee_number: true,
    employee_name: true,
    department_id: true,
    hire_date: true,
    employment_status: true,
    create_user: true,
    create_dt: true,
    update_user: true,
    update_dt: true,
} as const;

/**
 * 사원 목록 조건 조회
 *
 * - 사번 및 사원명 검색, 전체 조회 권한이 있는 경우 로그인 ID 검색
 * - 회원가입 상태로 필터링
 * - 전체 조회 권한이 있는 경우만 개인정보 및 로그인 ID 반환
 * - 계정 속성은 로그인 ID만 선택하며 기본 참조 목록에는 반영하지 않음
 *
 * @param keyword - 검색어
 * @param includePersonal - 전체 조회 권한 보유 여부
 * @param registrationStatus - 회원가입 상태 검색 조건
 * @returns 사원 목록 및 소속 부서 정보
 */
async function getEmployees(
    keyword: string = "",
    includePersonal: boolean = false,
    registrationStatus: EmployeeRegistrationFilter = "ALL"
) {

    // 검색어와 회원가입 상태는 서로 독립적인 조건입니다.
    const where: Prisma.employeesWhereInput = {};

    if (registrationStatus !== "ALL") {
        where.registered_yn = registrationStatus;
    }

    if (keyword) {
        where.OR = [
            {
                employee_number: {
                    contains: keyword,
                },
            },
            {
                employee_name: {
                    contains: keyword,
                },
            },
        ];

        // 로그인 ID 검색을 통한 계정 정보 추측도 전체 조회 권한으로 제한합니다.
        if (includePersonal) {
            where.OR.push({
                users: {
                    is: {
                        login_id: {
                            contains: keyword,
                        },
                    },
                },
            });
        }
    }

    const employees = await prisma.employees.findMany({
        where,
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            department_id: true,
            hire_date: true,
            employment_status: true,
            registered_yn: true,

            // 개인정보 및 계정 정보 조회 범위는 서버 권한 기준으로 결정합니다.
            email: includePersonal,
            mobile_phone: includePersonal,
            birth_date: includePersonal,
            users: includePersonal
                ? {
                    select: {
                        login_id: true,
                    },
                }
                : false,

            // 소속 부서 정보
            departments: {
                select: {
                    department_id: true,
                    department_name: true,
                },
            },

            // 공통 감사 메타데이터
            create_user: true,
            create_dt: true,
            update_user: true,
            update_dt: true,
        },

        orderBy: {
            employee_id: "asc",
        },
    });

    // 사용자 관계 객체를 노출하지 않고 로그인 ID만 목록 데이터로 반환합니다.
    return employees.map(({ users, ...employee }) => ({
        ...employee,
        ...(includePersonal
            ? { login_id: users?.login_id ?? null }
            : {}),
    }));
}

/**
 * 사원 등록
 *
 * 전달받은 사원 정보를 DB에 저장합니다.
 * 등록 결과에서는 개인정보를 제외합니다.
 *
 * @param employeeNumber - 사번
 * @param employeeName - 사원명
 * @param departmentId - 소속 부서 ID
 * @param email - 이메일
 * @param mobilePhone - 휴대전화
 * @param birthDate - 생년월일
 * @param hireDate - 입사일
 * @param employmentStatus - 재직 상태
 * @param currentUserId - 인증 사용자 ID (users.user_id)
 * @returns 등록된 사원 기본 정보
 */
async function createEmployee(
    employeeNumber: string,
    employeeName: string,
    departmentId: number,
    email: string | null,
    mobilePhone: string | null,
    birthDate: string | null,
    hireDate: string,
    employmentStatus: string,
    currentUserId: number
) {
    return prisma.$transaction(async tx => {
        await lockAdminRole(tx);
        const access = await getSystemManagementAccess(currentUserId, tx);
        const permissions = await getEffectivePermissions(currentUserId, tx);
        if (!permissions.permissions.includes("HR_EMPLOYEE_CREATE")) {
            throw new EmployeeServiceError(403, "사원 등록 권한이 없습니다.");
        }
        // 등록 가능한 공통코드인지 동일 트랜잭션에서 검증한다.
        if (
            !await areActiveBuiltinCodes(tx, [["EMPLOYMENT_STATUS", employmentStatus]])
        ) {
            throw new EmployeeServiceError(
                400,
                "유효한 재직 상태를 선택해 주세요."
            );
        }
        const department = await tx.departments.findUniqueOrThrow({
            where: {
                department_id: departmentId,
            },
        });
        if (department.is_system_mgr && !access.isAdmin) {
            throw new EmployeeServiceError(
                403,
                "ADMIN만 시스템 관리 부서에 사원을 등록할 수 있습니다."
            );
        }
        // 업무 데이터와 송신 메시지를 하나의 트랜잭션에서 처리합니다.
        const { email: employeeEmail, ...employee } =
            await tx.employees.create({
                data: {
                    employee_number: employeeNumber,
                    employee_name: employeeName,
                    department_id: departmentId,
                    email: email,
                    mobile_phone: mobilePhone,
                    birth_date: birthDate
                        ? new Date(`${birthDate}T00:00:00Z`)
                        : null,
                    hire_date: new Date(`${hireDate}T00:00:00Z`),
                    employment_status: employmentStatus,
                },

                // 이메일은 연계에만 사용하고 응답 객체에서 분리합니다.
                select: {
                    ...employeeMutationSelect,
                    email: true,
                },
            });

        // 감사 컬럼에는 로그인 ID가 아닌 작업자 사원 ID를 기록합니다.
        const actorId = await getInterfaceActorId(tx, currentUserId);

        // INSERT 메시지와 PREPARE 이력을 생성합니다.
        // 실제 외부 시스템 송신은 배치 단계에서 수행합니다.
        await prepareEmployeeMessage(
            tx,
            {
                ...employee,
                email: employeeEmail,
            },
            INTERFACE_OPERATION.INSERT,
            actorId
        );

        // 기존 반환 컬럼을 유지하고 이메일은 노출하지 않습니다.
        return employee;
    });
}

/**
 * 사원 정보 수정
 *
 * - 기본 사원 정보 수정
 * - 개인정보 수정 권한에 따른 수정 컬럼 제한
 * - 전달되지 않은 개인정보는 기존 값 유지
 * - 수정 결과에서는 개인정보 제외
 *
 * @param employeeId - 수정할 사원 ID
 * @param employeeNumber - 사번
 * @param employeeName - 사원명
 * @param departmentId - 부서 ID
 * @param email - 이메일
 * @param mobilePhone - 연락처
 * @param birthDate - 생년월일
 * @param hireDate - 입사일
 * @param employmentStatus - 재직 상태
 * @param canUpdatePersonal - 개인정보 수정 허용 여부
 * @param currentUserId - 인증 사용자 ID (users.user_id)
 * @returns 수정된 사원 기본 정보
 */
async function updateEmployee(
    employeeId: number,
    employeeNumber: string,
    employeeName: string,
    departmentId: number,
    email: string | null | undefined,
    mobilePhone: string | null | undefined,
    birthDate: string | null | undefined,
    hireDate: string,
    employmentStatus: string,
    canUpdatePersonal: boolean,
    currentUserId: number
) {
    const result = await prisma.$transaction(async tx => {
        await lockAdminRole(tx);
        const access = await getSystemManagementAccess(currentUserId, tx);
        const permissions = await getEffectivePermissions(currentUserId, tx);
        if (
            !permissions.permissions.some(
                code =>
                    code === "HR_EMPLOYEE_UPDATE_BASIC" ||
                    code === "HR_EMPLOYEE_UPDATE_ALL"
            )
        ) {
            throw new EmployeeServiceError(403, "사원 수정 권한이 없습니다.");
        }
        // 수정 대상 재직 상태가 활성 공통코드인지 동일 트랜잭션에서 검증
        if (
            !await areActiveBuiltinCodes(tx, [["EMPLOYMENT_STATUS", employmentStatus]])
        ) {
            throw new EmployeeServiceError(
                400,
                "유효한 재직 상태를 선택해 주세요."
            );
        }
        canUpdatePersonal =
            canUpdatePersonal &&
            permissions.permissions.includes("HR_EMPLOYEE_UPDATE_ALL");
        const current = await getEmployeeTarget(tx, employeeId);
        const next = await tx.departments.findUniqueOrThrow({
            where: {
                department_id: departmentId,
            },
        });
        const effectiveChanged =
            isSystemManagementDepartment(current.departments) !==
            isSystemManagementDepartment(next);
        if (
            !access.isAdmin &&
            (
                current.departments.is_system_mgr !== next.is_system_mgr ||
                effectiveChanged ||
                (current.users?.user_roles.length ?? 0) > 0
            )
        ) {
            throw new EmployeeServiceError(
                403,
                "ADMIN 보호 대상 또는 시스템 관리 부서 변경은 ADMIN만 가능합니다."
            );
        }
        // 개인정보 수정 권한 위반 차단
        if (
            !canUpdatePersonal &&
            (
                email !== undefined ||
                mobilePhone !== undefined ||
                birthDate !== undefined
            )
        ) {
            throw new Error("PERSONAL_UPDATE_FORBIDDEN");
        }

        // 실제 저장 결과에서 이메일을 분리하여 기존 응답 정책을 유지합니다.
        const { email: employeeEmail, ...employee } =
            await tx.employees.update({
                where: {
                    employee_id: employeeId,
                },

                data: {
                    // 기본 사원 정보 수정
                    employee_number: employeeNumber,
                    employee_name: employeeName,
                    department_id: departmentId,
                    hire_date: new Date(`${hireDate}T00:00:00Z`),
                    employment_status: employmentStatus,

                    // 개인정보 수정 권한이 있는 경우에만 반영
                    ...(canUpdatePersonal
                        ? {
                            ...(email !== undefined
                                ? { email }
                                : {}),

                            ...(mobilePhone !== undefined
                                ? { mobile_phone: mobilePhone }
                                : {}),

                            ...(birthDate !== undefined
                                ? {
                                    birth_date: birthDate
                                        ? new Date(`${birthDate}T00:00:00Z`)
                                        : null,
                                }
                                : {}),
                        }
                        : {}),

                    // 수정 일시 기록
                    update_dt: new Date(),
                },

                // 연계용 이메일은 업무 응답 객체에서 분리합니다.
                select: {
                    ...employeeMutationSelect,
                    email: true,
                },
            });

        // ERP 재직 상태를 연계 사용 여부(Y/N)로 변환합니다.
        const previousUseYn = resolveEmployeeUseYn(current.employment_status);
        const nextUseYn = resolveEmployeeUseYn(employee.employment_status);

        // 실제 송신 payload에 포함되는 값만 비교합니다.
        // 휴대전화·생년월일·입사일만 변경되면 메시지를 생성하지 않습니다.
        const interfaceChanged =
            current.employee_number !== employee.employee_number ||
            current.employee_name !== employee.employee_name ||
            current.department_id !== employee.department_id ||
            current.email !== employeeEmail ||
            previousUseYn !== nextUseYn;

        if (interfaceChanged) {
            const actorId = await getInterfaceActorId(tx, currentUserId);

            // 재직·휴직에서 퇴사로 변경된 경우에만 DEACTIVATE를 사용합니다.
            // 사원 재활성화 및 나머지 변경은 UPDATE로 기록합니다.
            const operationType =
                previousUseYn === "Y" && nextUseYn === "N"
                    ? INTERFACE_OPERATION.DEACTIVATE
                    : INTERFACE_OPERATION.UPDATE;

            // 기존 업무 데이터, 메시지, 처리 이력을 동일 tx에서 저장합니다.
            await prepareEmployeeMessage(
                tx,
                {
                    ...employee,
                    email: employeeEmail,
                },
                operationType,
                actorId
            );
        }

        // 공통 화면에 표시되는 사원 정보와 소속 부서가 변경되었는지 확인합니다.
        const cacheChanged =
            current.employee_number !== employee.employee_number ||
            current.employee_name !== employee.employee_name ||
            current.department_id !== employee.department_id ||
            effectiveChanged;

        // 연결된 사용자에게 캐시 버전 및 사용자 정보 갱신을 반영합니다.
        if (cacheChanged && current.users) {
            await incrementAuthCacheVersionForUser(tx, currentUserId);
        }

        return {
            employee,
            userId: cacheChanged ? current.users?.user_id : undefined,
        };
    });
    // 업무 트랜잭션 커밋 이후 기존 SSE 이벤트를 발행합니다.
    if (result.userId !== undefined) {
        await publishPermissionChangedEvent({
            scope: "USERS",
            userIds: [result.userId],
        });
    }
    return result.employee;
}

/**
 * 사원 정보 삭제
 *
 * 삭제 결과에서는 개인정보를 제외합니다.
 *
 * @param employeeId - 삭제할 사원의 고유 ID (PK)
 * @param currentUserId - 인증 사용자 ID (users.user_id)
 * @returns 삭제된 사원 기본 정보
 */
async function deleteEmployee(employeeId: number, currentUserId: number) {
    return prisma.$transaction(async tx => {
        await lockAdminRole(tx);

        const access = await getSystemManagementAccess(currentUserId, tx);
        const permissions = await getEffectivePermissions(currentUserId, tx);

        if (!permissions.permissions.includes("HR_EMPLOYEE_DELETE")) {
            throw new EmployeeServiceError(403, "사원 삭제 권한이 없습니다.");
        }

        const current = await getEmployeeTarget(tx, employeeId);

        if (
            !access.isAdmin &&
            (current.users?.user_roles.length ?? 0) > 0
        ) {
            throw new EmployeeServiceError(
                403,
                "ADMIN 보호 대상 사원은 삭제할 수 없습니다."
            );
        }

        // 원본 삭제 전에 작업자 사원 ID를 확보합니다.
        const actorId = await getInterfaceActorId(tx, currentUserId);

        // 기존 ERP 물리 삭제 정책과 FK 제약을 유지합니다.
        // 삭제 결과의 이메일은 연계 메시지에만 사용합니다.
        const { email: employeeEmail, ...employee } =
            await tx.employees.delete({
                where: {
                    employee_id: employeeId,
                },
                select: {
                    ...employeeMutationSelect,
                    email: true,
                },
            });

        // 외부 시스템에는 물리 삭제 대신 비활성화 메시지를 전달합니다.
        // RESIGNED는 송신 스냅샷에만 설정하며 기존 응답은 변경하지 않습니다.
        await prepareEmployeeMessage(
            tx,
            {
                ...employee,
                email: employeeEmail,
                employment_status: "RESIGNED",
                update_dt: new Date(),
            },
            INTERFACE_OPERATION.DEACTIVATE,
            actorId
        );

        return employee;
    });
}

/**
 * 사원 기본 참조 목록 조회
 *
 * - 다른 업무 화면에서 사원 선택 및 참조 시 사용
 * - 사원 관리용 전체 조회와 분리
 * - 일반 업무에 필요한 기본 정보만 반환
 * - 이메일, 연락처, 생년월일 등 개인정보 제외
 *
 * @returns 사원 기본 참조 목록
 */
async function getEmployeeReferences() {
    return prisma.employees.findMany({
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            department_id: true,
        },

        orderBy: {
            employee_id: "asc",
        },
    });
}

/**
 * 사용자 계정 미등록 사원 목록 조회
 *
 * - 사용자 등록 화면에서 사원 선택 시 사용
 * - 사용자 계정이 존재하지 않는 사원만 조회
 * - 비활성화된 사용자 계정도 등록 대상에서 제외
 * - 개인정보 및 사용자 계정 정보는 반환하지 않음
 *
 * @returns 사용자 계정 미등록 사원 기본 정보 목록
 */
async function getUnregisteredEmployeeReferences() {
    return prisma.employees.findMany({

        // 사용자 계정이 존재하지 않는 사원만 조회
        where: {
            users: {
                is: null,
            },
        },

        // 기본 참조 정보만 반환
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            department_id: true,
        },

        // 사원 ID 오름차순 정렬
        orderBy: {
            employee_id: "asc",
        },
    });
}

/** 외부 서비스 호출에 공통 실행 시간 추적을 적용합니다. */
const tracedGetEmployees = withServiceLogging(
    "EMPLOYEES",
    "getEmployees",
    getEmployees
);
export { tracedGetEmployees as getEmployees };

const tracedCreateEmployee = withServiceLogging(
    "EMPLOYEES",
    "createEmployee",
    createEmployee
);
export { tracedCreateEmployee as createEmployee };

const tracedUpdateEmployee = withServiceLogging(
    "EMPLOYEES",
    "updateEmployee",
    updateEmployee
);
export { tracedUpdateEmployee as updateEmployee };

const tracedDeleteEmployee = withServiceLogging(
    "EMPLOYEES",
    "deleteEmployee",
    deleteEmployee
);
export { tracedDeleteEmployee as deleteEmployee };

const tracedGetEmployeeReferences = withServiceLogging(
    "EMPLOYEES",
    "getEmployeeReferences",
    getEmployeeReferences
);
export { tracedGetEmployeeReferences as getEmployeeReferences };

const tracedGetUnregisteredEmployeeReferences = withServiceLogging(
    "EMPLOYEES",
    "getUnregisteredEmployeeReferences",
    getUnregisteredEmployeeReferences
);
export { tracedGetUnregisteredEmployeeReferences as getUnregisteredEmployeeReferences };
