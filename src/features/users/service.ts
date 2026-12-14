import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { AccountLockStatus } from "@/features/users/types";
import {
    getVerifiedIdentitySession,
} from "@/features/identity-verification/service";
import {
    validateConsents,
} from "@/features/terms/service";
import { CONSENT_AGREED } from "@/features/terms/constants";

import {
    normalizeLoginId,
    validateLoginId,
    validatePassword,
    LOGIN_ID_VALIDATION_MESSAGE,
    PASSWORD_VALIDATION_MESSAGE,
    validateEmployeeBasicInfo,
    type EmployeeBasicInfoInput,
} from "@/lib/validation";

import { getSystemManagementAccess } from "@/lib/system-management-policy";
import { lockAdminRole } from "@/lib/db-lock";
import { getEffectivePermissions } from "@/features/permissions/service";

/**
 * 회원가입 사원 기본정보 입력 타입
 *
 * - 공통 사원 기본정보 입력 타입 사용
 * - 이메일 및 주소는 필수 입력
 * - 휴대전화 번호는 사원 등록 정보를 사용
 * - 기존 회원가입 서비스 타입과의 호환성 유지
 */
export type RegisterBasicInfo = EmployeeBasicInfoInput;

/**
 * 사용자 목록 공통 조회 필드
 * - 일반 사용자 목록과 관리자 계정 목록에서 재사용
 * - 비밀번호 해시 및 인증 버전 제외
 */
const USER_LIST_SELECT = {
    user_id: true,
    employee_id: true,
    login_id: true,
    is_active: true,
    last_login_dt: true,
    create_dt: true,

    // 사원 기본정보 및 소속 부서
    employees: {
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            department_id: true,
            departments: {
                select: {
                    department_id: true,
                    department_name: true,
                },
            },
        },
    },

    // 직접 부여된 권한 정보
    user_roles: {
        select: {
            create_dt: true,
            roles: {
                select: {
                    role_id: true,
                    role_code: true,
                    role_name: true,
                    is_system: true,
                    use_yn: true,
                },
            },
        },
        orderBy: [
            {
                create_dt: "asc",
            },
            {
                role_id: "asc",
            },
        ],
    },
} satisfies Prisma.usersSelect;

/**
 * 직접 부여된 시스템 ADMIN 보호 여부 판정
 * - 역할 사용 여부와 관계없이 보호 대상으로 분류
 */
function isProtectedAdmin(user: {
    user_roles: { roles: { role_code: string; is_system: boolean } }[];
}): boolean {
    return user.user_roles.some(
        ({ roles }) => roles.role_code === "ADMIN" && roles.is_system
    );
}

/**
 * 사용자 목록 조회
 *
 * - 사원 기본정보 및 소속 부서 정보 포함
 * - 직접 부여된 사용자 권한 정보 포함
 * - 권한 부여일 기준 오름차순 정렬
 * - 동일한 부여일은 권한 ID 기준 정렬
 * - 비밀번호 해시 및 불필요한 개인정보 제외
 */
export async function getUsers() {
    const users = await prisma.users.findMany({
        select: USER_LIST_SELECT,
        orderBy: {
            user_id: "desc",
        },
    });
    // 비활성 ADMIN 역할도 보호 대상으로 분류합니다.
    return users.map((user) => ({
        ...user,
        is_protected_admin: isProtectedAdmin(user),
    }));
}

/**
 * 관리자 전용 계정 관리 목록 조회
 *
 * - 공통 사용자 조회 필드 및 정렬 순서 유지
 * - 계정 잠금 관련 DB 컬럼 5개 추가 조회
 * - 목록 조회 시점의 유효 잠금 상태 계산
 * - 만료된 일시적 잠금은 NORMAL로 판정
 * - 조회 과정에서 DB 변경 및 이벤트 발행 없음
 * - 호출 API에서 시스템 관리 접근 권한 검사 필요
 */
export async function getUserAccounts() {
    const users = await prisma.users.findMany({
        select: {
            ...USER_LIST_SELECT,
            login_fail_count: true,
            last_login_fail_dt: true,
            is_locked: true,
            locked_dt: true,
            lock_expire_dt: true,
        },
        orderBy: {
            user_id: "desc",
        },
    });

    // 모든 계정에 동일한 조회 기준 시각을 적용합니다.
    const now = Date.now();

    return users.map((user) => {
        let accountLockStatus: AccountLockStatus = "NORMAL";

        if (user.is_locked) {
            if (user.lock_expire_dt === null) {
                // 만료 일시가 없는 잠금은 영구 잠금입니다.
                accountLockStatus = "PERMANENT";
            } else if (user.lock_expire_dt.getTime() > now) {
                // 만료 일시가 지나지 않은 경우에만 일시적 잠금입니다.
                accountLockStatus = "TEMPORARY";
            }
        }

        // 원본 DB 잠금 정보는 유지하고 유효 상태를 별도로 반환합니다.
        // Date 필드는 API JSON 응답에서 ISO 문자열로 직렬화됩니다.
        return {
            ...user,
            is_protected_admin: isProtectedAdmin(user),
            account_lock_status: accountLockStatus,
        };
    });
}

/**
 * 사용자 계정 생성 공통 처리
 *
 * - 전달받은 트랜잭션 객체 사용
 * - 사원 ID와 로그인 ID를 연결
 * - 해시 처리된 비밀번호 저장
 * - 기본 활성화 상태로 생성
 * - 기본 USER 권한 자동 부여
 * - 회원가입 여부 변경은 호출하는 함수에서 처리
 *
 * @param tx Prisma 트랜잭션 객체
 * @param employeeId 사원 ID
 * @param loginId 로그인 ID
 * @param passwordHash 비밀번호 해시
 * @param createUserId 등록자 사원 ID
 * @returns 생성된 사용자 정보
 */
async function createUserWithTransaction(
    tx: Prisma.TransactionClient,
    employeeId: number,
    loginId: string,
    passwordHash: string,
    createUserId?: number
) {
    /**
     * 기본 USER 권한 조회
     *
     * - 시스템 권한 여부 확인
     * - 권한 사용 여부 확인
     */
    const defaultRole = await tx.roles.findUnique({
        where: {
            role_code: "USER",
        },
        select: {
            role_id: true,
            is_system: true,
            use_yn: true,
        },
    });

    /**
     * 기본 USER 권한 유효성 검사
     *
     * 기본 권한이 없거나 사용할 수 없는 경우
     * 사용자 계정 생성 중단
     */
    if (
        !defaultRole ||
        !defaultRole.is_system ||
        defaultRole.use_yn !== "Y"
    ) {
        throw new Error("기본 USER 권한을 사용할 수 없습니다.");
    }

    /**
     * 사용자 계정 생성
     */
    const user = await tx.users.create({
        data: {
            employee_id: employeeId,
            login_id: loginId,
            password_hash: passwordHash,
            is_active: true,
            create_user: createUserId ?? null,
        },
        select: {
            user_id: true,
            employee_id: true,
            login_id: true,
            is_active: true,
            create_dt: true,
        },
    });

    /**
     * 기본 USER 권한 자동 부여
     *
     * - 생성된 사용자 ID와 USER 권한 ID 연결
     * - 사용자 계정 생성과 동일한 트랜잭션 사용
     */
    await tx.user_roles.create({
        data: {
            user_id: user.user_id,
            role_id: defaultRole.role_id,
            create_user: createUserId ?? null,
        },
    });

    /**
     * 생성된 사용자 정보 반환
     */
    return user;
}

/**
 * 사용자 계정 등록
 *
 * - 로그인 ID 정규화 및 유효성 검사
 * - 비밀번호 유효성 검사
 * - 다른 사원의 사번과 로그인 ID 중복 검사
 * - 사원 ID와 로그인 ID를 연결
 * - 비밀번호는 bcrypt 해시로 저장
 * - 기본 활성화 상태로 생성
 * - 사원의 회원가입 여부를 Y로 변경
 * - 계정 생성 및 회원가입 여부 변경을 트랜잭션으로 처리
 */
export async function createUser(
    employeeId: number,
    loginId: string,
    password: string
) {
    /**
     * 로그인 ID 정규화 및 유효성 검사
     */
    const normalizedLoginId = normalizeLoginId(loginId);

    if (!validateLoginId(normalizedLoginId)) {
        throw new Error(LOGIN_ID_VALIDATION_MESSAGE);
    }

    /**
     * 비밀번호 유효성 검사
     */
    if (
        !validatePassword(password) ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        throw new Error(PASSWORD_VALIDATION_MESSAGE);
    }

    /**
     * 비밀번호 해시 생성
     */
    const passwordHash = await bcrypt.hash(password, 12);

    return prisma.$transaction(async (tx) => {
        /**
         * 다른 사원의 사번과 로그인 ID 중복 여부 확인
         *
         * - 다른 사원의 최초 로그인과 충돌 방지
         * - 본인의 사번은 로그인 ID로 사용 가능
         */
        const existingEmployee = await tx.employees.findUnique({
            where: {
                employee_number: normalizedLoginId,
            },
            select: {
                employee_id: true,
            },
        });

        if (
            existingEmployee &&
            existingEmployee.employee_id !== employeeId
        ) {
            throw new Error(
                "사용할 수 없는 로그인 ID입니다."
            );
        }

        /**
         * 사용자 계정 생성
         */
        const user = await createUserWithTransaction(
            tx,
            employeeId,
            normalizedLoginId,
            passwordHash
        );

        /**
         * 사원 회원가입 여부 변경
         */
        await tx.employees.update({
            where: {
                employee_id: employeeId,
            },
            data: {
                registered_yn: "Y",
                update_dt: new Date(),
            },
        });

        return user;
    });
}

/**
 * 사원 직접 회원가입
 *
 * - 최초 로그인 사원 정보 확인
 * - 본인인증 완료 세션 검증
 * - 로그인 ID 및 비밀번호 유효성 검사
 * - 약관 유형 및 버전 검증
 * - 필수 약관 동의 여부 검증
 * - 필수 사원 기본정보 유효성 검사
 * - 비밀번호 bcrypt 해시 처리
 * - 본인인증 세션 사용 처리
 * - 사용자 계정 생성
 * - 사원의 회원가입 여부 변경
 * - 사원 기본정보 생성 또는 갱신
 * - 약관 동의 이력 저장
 * - 모든 DB 변경을 하나의 트랜잭션으로 처리
 *
 * @param employeeId 최초 로그인 사원 ID
 * @param employeeNumber 최초 로그인 사번
 * @param sessionToken 본인인증 세션 토큰
 * @param loginId 로그인 ID
 * @param password 비밀번호
 * @param consents 약관 동의 정보
 * @param basicInfo 회원가입 사원 기본정보
 */
export async function registerUser(
    employeeId: number,
    employeeNumber: string,
    sessionToken: string,
    loginId: string,
    password: string,
    consents: unknown,
    basicInfo: unknown
) {
    /**
     * 로그인 ID 정규화 및 유효성 검사
     *
     * - 영문 대문자를 소문자로 변환
     * - 영문 소문자 및 숫자만 허용
     * - 4~20자
     */
    const normalizedLoginId = normalizeLoginId(loginId);

    if (!validateLoginId(normalizedLoginId)) {
        throw new Error(LOGIN_ID_VALIDATION_MESSAGE);
    }

    /**
     * 비밀번호 유효성 검사
     *
     * - 8~20자
     * - 영문, 숫자, 특수문자 필수 포함
     * - bcrypt 최대 입력 길이 제한
     */
    if (
        !validatePassword(password) ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        throw new Error(PASSWORD_VALIDATION_MESSAGE);
    }

    /**
     * 약관 유형, 버전 및 필수 동의 여부 검증
     */
    const { consents: validatedConsents } =
        validateConsents(consents);

    /**
     * 필수 사원 기본정보 정규화 및 유효성 검사
     *
     * - 공통 개인정보 검증 모듈 사용
     * - 입력 데이터 타입 검증
     * - 이메일 및 주소 앞뒤 공백 제거
     * - 필수 입력 여부 및 최대 입력 길이 검사
     * - 이메일 형식 및 우편번호 유효성 검사
     * - 검증 완료된 개인정보만 추출
     *
     * 회원가입 및 내 정보 수정에서 동일한
     * 개인정보 유효성 검사 정책을 적용합니다.
     */
    const {
        personalEmail,
        postalCode,
        address,
        addressDetail,
    } = validateEmployeeBasicInfo(basicInfo);

    /**
     * 본인인증 완료 세션 조회 및 검증
     */
    const verifiedSession =
        await getVerifiedIdentitySession(
            sessionToken,
            employeeId
        );

    if (!verifiedSession) {
        throw new Error(
            "유효한 본인인증 세션이 존재하지 않습니다."
        );
    }

    /**
     * 최초 로그인 사번 일치 여부 확인
     */
    if (
        verifiedSession.employeeNumber !== employeeNumber
    ) {
        throw new Error(
            "최초 로그인 사원 정보가 일치하지 않습니다."
        );
    }

    /**
     * 본인인증 세션 토큰 해시 생성
     */
    const sessionTokenHash = createHash("sha256")
        .update(sessionToken)
        .digest("hex");

    /**
     * 비밀번호 해시 생성
     *
     * - 트랜잭션 실행 전에 해시 처리
     * - 트랜잭션 점유 시간 최소화
     */
    const passwordHash = await bcrypt.hash(password, 12);

    /**
     * 회원가입 트랜잭션 처리
     */
    return prisma.$transaction(async (tx) => {
        const now = new Date();

        /**
         * 본인인증 세션 사용 처리
         *
         * - 회원가입 전용 본인인증 목적 확인
         * - 회원가입용 인증 버전 NULL 여부 확인
         * - 최초 로그인 사원 ID 일치 확인
         * - 본인인증 완료 상태 확인
         * - 만료 및 사용 여부 재확인
         * - 중복 회원가입 요청 방지
         */
        const verificationResult =
            await tx.identity_verifications.updateMany({
                where: {
                    verification_id:
                    verifiedSession.verificationId,
                    session_token_hash: sessionTokenHash,
                    verification_purpose: "REGISTER",
                    employee_id: employeeId,
                    auth_version: null,
                    verification_status: "VERIFIED",
                    verified_dt: {
                        not: null,
                    },
                    used_dt: null,
                    expire_dt: {
                        gt: now,
                    },
                },
                data: {
                    verification_status: "USED",
                    used_dt: now,
                    update_user: employeeId,
                    update_dt: now,
                },
            });

        if (verificationResult.count !== 1) {
            throw new Error(
                "본인인증 세션을 사용할 수 없습니다."
            );
        }

        /**
         * 현재 사원 정보 조회
         *
         * - 본인인증 이후 사원 정보 변경 여부 확인
         */
        const employee = await tx.employees.findUnique({
            where: {
                employee_id: employeeId,
            },
            select: {
                employee_name: true,
                birth_date: true,
                mobile_phone: true,
            },
        });

        if (
            !employee ||
            !employee.birth_date ||
            !employee.mobile_phone
        ) {
            throw new Error(
                "최초 로그인 사원 정보가 일치하지 않습니다."
            );
        }

        /**
         * 휴대전화 번호 비교를 위한 정규화
         *
         * - DB에 저장된 원본 번호는 변경하지 않음
         */
        const normalizedPhone =
            employee.mobile_phone.replace(/\D/g, "");

        const mobilePhone =
            normalizedPhone.startsWith("8210")
                ? "0" + normalizedPhone.slice(2)
                : normalizedPhone;

        /**
         * 본인인증 정보 최종 비교
         */
        if (
            employee.employee_name !==
            verifiedSession.employeeName ||
            employee.birth_date
                .toISOString()
                .slice(0, 10) !==
            verifiedSession.birthDate ||
            mobilePhone !== verifiedSession.mobilePhone
        ) {
            throw new Error(
                "최초 로그인 사원 정보가 일치하지 않습니다."
            );
        }

        /**
         * 사원의 회원가입 가능 상태 재검증 및 갱신
         *
         * - 재직 중인 미가입 사원만 처리
         * - 최초 로그인 사번 일치 여부 확인
         * - 본인인증 이후 사원 정보 변경 방지
         * - 동시 회원가입 요청 방지
         */
        const employeeResult =
            await tx.employees.updateMany({
                where: {
                    employee_id: employeeId,
                    employee_number: employeeNumber,
                    employee_name: employee.employee_name,
                    birth_date: employee.birth_date,
                    mobile_phone: employee.mobile_phone,
                    employment_status: "재직",
                    registered_yn: "N",
                    users: {
                        is: null,
                    },
                },
                data: {
                    registered_yn: "Y",
                    update_user: employeeId,
                    update_dt: now,
                },
            });

        if (employeeResult.count !== 1) {
            throw new Error(
                "회원가입이 가능한 사원 상태가 아닙니다."
            );
        }

        /**
         * 기존 로그인 ID 중복 여부 확인
         */
        const existingUser = await tx.users.findUnique({
            where: {
                login_id: normalizedLoginId,
            },
            select: {
                user_id: true,
            },
        });

        if (existingUser) {
            throw new Error(
                "이미 사용 중인 로그인 ID입니다."
            );
        }

        /**
         * 다른 사원의 사번과 로그인 ID 중복 여부 확인
         *
         * - 다른 사원의 최초 로그인과 충돌 방지
         * - 본인의 사번은 로그인 ID로 사용 가능
         */
        const existingEmployee =
            await tx.employees.findUnique({
                where: {
                    employee_number: normalizedLoginId,
                },
                select: {
                    employee_id: true,
                },
            });

        if (
            existingEmployee &&
            existingEmployee.employee_id !== employeeId
        ) {
            throw new Error(
                "사용할 수 없는 로그인 ID입니다."
            );
        }

        /**
         * 사용자 계정 생성
         *
         * - 회원가입 여부는 앞 단계에서 변경 완료
         * - 본인인증된 사원 ID를 등록자로 저장
         */
        const user = await createUserWithTransaction(
            tx,
            employeeId,
            normalizedLoginId,
            passwordHash,
            employeeId
        );

        /**
         * 사원 기본정보 생성 또는 갱신
         *
         * - 기존 사원 기본정보가 있으면 갱신
         * - 기존 사원 기본정보가 없으면 생성
         * - 생성된 사용자 계정 ID 연결
         * - 필수 입력된 이메일 및 주소 저장
         * - 휴대전화 번호는 변경하지 않음
         */
        await tx.employee_basic_info.upsert({
            where: {
                employee_id: employeeId,
            },
            create: {
                employee_id: employeeId,
                user_id: user.user_id,
                personal_email: personalEmail,
                postal_code: postalCode,
                address: address,
                address_detail: addressDetail,
                create_user: employeeId,
                create_dt: now,
            },
            update: {
                user_id: user.user_id,
                personal_email: personalEmail,
                postal_code: postalCode,
                address,
                address_detail: addressDetail,
                update_user: employeeId,
                update_dt: now,
            },
        });

        /**
         * 가입 당시 약관 동의 이력 저장
         *
         * - ERP 시스템 이용약관
         * - 개인정보 수집 및 이용 동의
         * - SMS 수신 동의
         * - 이메일 수신 동의
         * - 미동의 선택 항목도 N으로 기록
         * - agreed_dt는 실제 동의한 항목에만 기록
         */
        await tx.user_consents.createMany({
            data: validatedConsents.map((consent) => ({
                user_id: user.user_id,
                consent_type: consent.consentType,
                consent_version: consent.consentVersion,
                agreed_yn: consent.agreed
                    ? CONSENT_AGREED.YES
                    : CONSENT_AGREED.NO,
                agreed_dt: consent.agreed ? now : null,
                create_user: employeeId,
                create_dt: now,
            })),
        });

        /**
         * 회원가입 완료 정보 반환
         */
        return user;
    });
}

/**
 * 계정 상태 변경 권한 검사 유형
 *
 * - USER_MANAGEMENT: 기존 사용자 관리 권한 검사
 * - ADMIN_ACCOUNT: 관리자 전용 계정 관리 권한 검사
 */
type AccountStatusManagementType =
    | "USER_MANAGEMENT"
    | "ADMIN_ACCOUNT";

/**
 * 사용자 계정 수정
 *
 * - 로그인 ID 변경 불가
 * - 계정 활성화 여부 변경
 * - 비밀번호 및 권한은 별도 관리
 * - 요청자 계정 활성 상태 재검증
 * - 요청자 비밀번호 변경 필요 상태 재검증
 * - 계정 상태 변경 관리 유형별 권한 검사
 * - 자기 계정 비활성화 방지
 * - 일반 권한 보유자의 ADMIN 계정 수정 방지
 * - 마지막 활성 ADMIN 계정 비활성화 방지
 * - 관리자 권한 해제와 동일한 DB 잠금 사용
 * - 실제 계정 상태 변경 여부 확인
 * - 수정자 사원 ID 및 수정일시 기록
 * - 수정된 사용자 정보 및 상태 변경 여부 반환
 * - 트랜잭션 완료 이후 실시간 이벤트 발행에 활용
 * - 요청자의 최신 사용자 수정 권한 재검증
 *
 * @param userId 수정할 사용자 ID
 * @param isActive 계정 활성화 여부
 * @param authenticatedUserId 요청자 사용자 ID
 * @param managementType 계정 상태 변경 권한 검사 유형
 */
export async function updateUser(
    userId: number,
    isActive: boolean,
    authenticatedUserId: number,
    managementType: AccountStatusManagementType =
    "USER_MANAGEMENT"
) {
    return prisma.$transaction(async (tx) => {

        /**
         * ADMIN 시스템 권한 행 잠금
         *
         * - 관리자 권한 해제와 동일한 잠금 사용
         * - 동시 요청에 의한 마지막 활성 관리자 상실 방지
         * - 관리자 권한 검사와 계정 상태 변경을
         *   동일한 트랜잭션에서 처리
         */
        await lockAdminRole(tx);

        /**
         * 요청자 정보 조회
         *
         * - 수정자 기록에 사용할 사원 ID 조회
         * - 계정 활성 상태 재검증
         * - 비밀번호 변경 필요 상태 재검증
         * - ADMIN 시스템 권한 보유 여부 확인
         */
        const authenticatedUser = await tx.users.findUnique({
            where: {
                user_id: authenticatedUserId,
            },
            select: {
                employee_id: true,
                is_active: true,
                password_change_required: true,
                user_roles: {
                    select: {
                        roles: {
                            select: {
                                role_code: true,
                                is_system: true,
                                use_yn: true,
                            },
                        },
                    },
                },
            },
        });

        /**
         * 요청자 계정 유효성 재검증
         *
         * - 존재하지 않는 사용자 접근 방지
         * - 비활성화된 사용자 접근 방지
         * - 비밀번호 변경이 필요한 사용자 접근 방지
         */
        if (
            !authenticatedUser ||
            !authenticatedUser.is_active ||
            authenticatedUser.password_change_required
        ) {
            throw new Error(
                "유효하지 않은 사용자 계정입니다."
            );
        }

        /**
         * 요청자의 활성 ADMIN 권한 보유 여부 확인
         */
        const isAuthenticatedUserAdmin =
            authenticatedUser.user_roles.some(
                (userRole) =>
                    userRole.roles.role_code === "ADMIN" &&
                    userRole.roles.is_system &&
                    userRole.roles.use_yn === "Y"
            );

        /**
         * 계정 상태 변경 관리 유형별 권한 재검증
         *
         * USER_MANAGEMENT:
         * - 기존 사용자 관리 기능에서 호출
         * - SYS_USER_UPDATE 유효 권한 검사
         *
         * ADMIN_ACCOUNT:
         * - 관리자 전용 계정 관리 기능에서 호출
         * - 시스템 관리 접근 권한 검사
         *
         * API에서 권한을 검사하더라도
         * DB Lock 획득 이전에 요청자의 권한이
         * 변경되거나 해제될 수 있습니다.
         *
         * 따라서 공통 DB Lock 획득 이후
         * 동일한 트랜잭션 객체를 사용하여
         * 요청자의 최신 권한을 다시 검사합니다.
         *
         * API 이외의 경로에서 서비스를 호출하더라도
         * 동일한 권한 검증 정책을 적용합니다.
         */
        if (managementType === "USER_MANAGEMENT") {

            /**
             * 요청자의 최신 유효 권한 조회
             *
             * 직접 부여된 역할, 상속 역할, 메뉴 접근 권한,
             * 상세 권한 및 사용자별 예외 권한이 반영된
             * 최종 유효 권한을 기준으로 검사합니다.
             *
             * 사용자 수정 권한이 없는 경우
             * 계정 상태 변경 작업을 중단합니다.
             */
            const effectivePermissions =
                await getEffectivePermissions(
                    authenticatedUserId,
                    tx
                );

            if (
                !effectivePermissions.permissions.includes(
                    "SYS_USER_UPDATE"
                )
            ) {
                throw new Error(
                    "사용자 수정 권한이 없습니다."
                );
            }

        } else if (managementType === "ADMIN_ACCOUNT") {

            /**
             * 관리자 전용 계정 관리 권한 검사
             *
             * - ADMIN 또는 유효한 시스템 관리 담당자 허용
             * - 일반 사용자 수정 권한과 별도로 검사
             * - SYS_USER_UPDATE 권한만으로 접근 불가
             */
            const access = await getSystemManagementAccess(authenticatedUserId, tx);
            if (!access.canAccessSystemManagement) {
                throw new Error(
                    "시스템 관리 권한이 필요합니다."
                );
            }

        } else {

            /**
             * 지원하지 않는 계정 상태 변경 유형 차단
             *
             * 정의되지 않은 관리 유형으로 호출되는 경우
             * 권한 검사를 우회하지 못하도록 처리합니다.
             */
            throw new Error(
                "유효하지 않은 계정 관리 유형입니다."
            );
        }

        /**
         * 자기 계정 비활성화 방지
         *
         * API 이외의 경로에서 서비스를 호출하더라도
         * 동일한 보호 정책 적용
         */
        if (
            userId === authenticatedUserId &&
            !isActive
        ) {
            throw new Error(
                "자신의 계정은 비활성화할 수 없습니다."
            );
        }

        /**
         * 수정 대상 사용자 조회
         *
         * - 기존 계정 활성 상태 확인
         * - 현재 사용자 인증 버전 확인
         * - ADMIN 시스템 권한 보유 여부 확인
         * - 실제 변경사항이 없는 경우 반환할
         *   사용자 기본정보 함께 조회
         *
         * 인증 버전은 계정 비활성화 처리 및
         * 동시 인증 정보 변경 여부 확인에 사용합니다.
         */
        const targetUser = await tx.users.findUnique({
            where: {
                user_id: userId,
            },
            select: {
                user_id: true,
                employee_id: true,
                login_id: true,
                is_active: true,
                auth_version: true,
                update_dt: true,

                user_roles: {
                    select: {
                        roles: {
                            select: {
                                role_code: true,
                                is_system: true,
                                use_yn: true,
                            },
                        },
                    },
                },
            },
        });

        /**
         * 사용자 존재 여부 확인
         */
        if (!targetUser) {
            throw new Error(
                "존재하지 않는 사용자입니다."
            );
        }

        /**
         * ADMIN 시스템 권한 보유 여부 확인
         *
         * 관리자 계정 보호는 권한 사용 여부와 관계없이 적용
         */
        const isTargetAdmin =
            targetUser.user_roles.some(
                (userRole) =>
                    userRole.roles.role_code === "ADMIN" &&
                    userRole.roles.is_system
            );

        /**
         * 일반 권한 보유자의 ADMIN 계정 수정 방지
         *
         * SYS_USER_UPDATE 권한이 있더라도
         * ADMIN 계정은 활성 ADMIN 권한 보유자만 수정 가능
         */
        if (
            isTargetAdmin &&
            !isAuthenticatedUserAdmin
        ) {
            throw new Error(
                "관리자 계정은 관리자만 수정할 수 있습니다."
            );
        }

        /**
         * 실제 계정 활성 상태 변경 여부 확인
         *
         * 현재 DB에 저장된 계정 활성 상태와
         * 요청받은 계정 활성 상태를 비교합니다.
         *
         * - true → false: 계정 비활성화
         * - false → true: 계정 활성화
         * - 동일한 상태: 변경사항 없음
         *
         * 공통 DB Lock 획득 이후 조회한 정보를
         * 기준으로 실제 변경 여부를 판단합니다.
         */
        const isStatusChanged =
            targetUser.is_active !== isActive;

        /**
         * 변경사항이 없는 경우 UPDATE 생략
         *
         * - 기존 사용자 정보 반환
         * - 실제 상태 변경 여부를 false로 반환
         * - 인증 무효화 버전을 null로 반환
         * - 불필요한 DB UPDATE 방지
         * - 불필요한 update_user 변경 방지
         * - 불필요한 update_dt 변경 방지
         * - 불필요한 auth_version 증가 방지
         * - 불필요한 Redis Pub/Sub 이벤트 발행 방지
         *
         * 기존 API 응답 구조를 유지하기 위해
         * 권한 검사에 사용한 user_roles 정보와
         * 내부 인증 버전은 사용자 정보에 포함하지 않습니다.
         *
         * 요청자 및 관리자 계정 보호 정책은
         * 변경사항이 없는 요청에도 동일하게 적용합니다.
         */
        if (!isStatusChanged) {
            return {
                user: {
                    user_id: targetUser.user_id,
                    employee_id: targetUser.employee_id,
                    login_id: targetUser.login_id,
                    is_active: targetUser.is_active,
                    update_dt: targetUser.update_dt,
                },
                isStatusChanged: false,
                invalidatedAuthVersion: null,
            };
        }

        /**
         * 수정 대상자의 활성 ADMIN 권한 보유 여부 확인
         */
        const isTargetActiveAdmin =
            targetUser.user_roles.some(
                (userRole) =>
                    userRole.roles.role_code === "ADMIN" &&
                    userRole.roles.is_system &&
                    userRole.roles.use_yn === "Y"
            );

        /**
         * 활성 관리자 계정 비활성화 요청 검사
         */
        if (
            !isActive &&
            targetUser.is_active &&
            isTargetActiveAdmin
        ) {
            /**
             * 현재 활성 관리자 계정 수 조회
             */
            const activeAdminCount =
                await tx.users.count({
                    where: {
                        is_active: true,
                        user_roles: {
                            some: {
                                roles: {
                                    role_code: "ADMIN",
                                    is_system: true,
                                    use_yn: "Y",
                                },
                            },
                        },
                    },
                });

            /**
             * 마지막 활성 관리자 계정 보호
             */
            if (activeAdminCount <= 1) {
                throw new Error(
                    "마지막 관리자 계정은 비활성화할 수 없습니다."
                );
            }
        }

        /**
         * 기존 사용자 인증 무효화 필요 여부 확인
         *
         * - 활성 계정에서 비활성 계정으로 변경되는 경우
         *   기존 로그인 세션을 무효화합니다.
         *
         * - 비활성 계정에서 활성 계정으로 변경되는 경우
         *   기존 인증 버전을 유지합니다.
         *
         * 계정 비활성화 시 인증 버전을 증가시켜
         * 이후 계정이 다시 활성화되더라도
         * 비활성화 이전에 발급된 JWT가
         * 다시 유효해지지 않도록 처리합니다.
         */
        const shouldInvalidateAuth =
            targetUser.is_active && !isActive;

        /**
         * 사용자 인증 버전 최대 범위 확인
         *
         * - 계정 비활성화 시에만 검사
         * - MySQL signed INT 최대값 초과 방지
         * - 기존 비밀번호 변경 및 재설정 정책과 동일
         *
         * 인증 버전을 임의로 초기화하면
         * 이전 JWT가 다시 유효해질 수 있으므로
         * 인증 버전을 초기화하지 않습니다.
         */
        if (
            shouldInvalidateAuth &&
            targetUser.auth_version >= 2147483647
        ) {
            throw new Error(
                "ACCOUNT_STATUS_AUTH_VERSION_LIMIT"
            );
        }

        /**
         * 사용자 계정 상태 변경 일시 생성
         *
         * DB UPDATE 및 서비스 반환 데이터에서
         * 동일한 변경 일시를 사용합니다.
         */
        const updateDt = new Date();

        /**
         * 사용자 계정 활성 상태 및 인증 버전 변경
         *
         * 실제 계정 활성 상태가 변경된 경우에만
         * DB UPDATE를 수행합니다.
         *
         * ADMIN 시스템 권한 행 잠금은
         * 관리자 권한 변경 및 계정 상태 변경 요청을
         * 직렬화하기 위한 목적으로 사용합니다.
         *
         * 비밀번호 변경 및 재설정 요청에서는
         * 동일한 ADMIN 행 잠금을 사용하지 않으므로
         * 사용자 인증 버전을 포함한 조건부 UPDATE를
         * 추가로 적용합니다.
         *
         * 다음 조건이 모두 일치하는 경우에만
         * 계정 상태 변경을 수행합니다.
         *
         * - 사용자 ID 일치
         * - 사원 ID 일치
         * - 기존 계정 활성 상태 일치
         * - 기존 사용자 인증 버전 일치
         *
         * 계정 비활성화 시 계정 상태 변경과
         * 인증 버전 증가를 하나의 UPDATE에서 처리합니다.
         *
         * 인증 버전은 DB의 원자적 증가 연산을
         * 사용하여 기존 값에서 1 증가시킵니다.
         *
         * 계정 활성화 시에는 인증 버전을 변경하지 않습니다.
         *
         * 수정자는 로그인 사용자 ID가 아닌
         * 요청자의 사원 ID를 사용하여 기록합니다.
         */
        const updateResult = await tx.users.updateMany({
            where: {
                user_id: userId,
                employee_id: targetUser.employee_id,
                is_active: targetUser.is_active,
                auth_version: targetUser.auth_version,
            },
            data: {
                is_active: isActive,

                ...(shouldInvalidateAuth
                    ? {
                        auth_version: {
                            increment: 1,
                        },
                    }
                    : {}),

                update_user: authenticatedUser.employee_id,
                update_dt: updateDt,
            },
        });

        /**
         * 사용자 계정 상태 변경 결과 확인
         *
         * 조건부 UPDATE의 변경 건수가 1이 아닌 경우
         * 대상 사용자 조회 이후 다른 요청에 의해
         * 사용자 정보가 변경된 것으로 판단합니다.
         *
         * - 계정 활성 상태 변경
         * - 비밀번호 변경 또는 재설정
         * - 사용자 인증 버전 변경
         * - 대상 사용자 삭제
         *
         * 충돌이 발생한 경우 현재 요청을 중단하고
         * 트랜잭션을 롤백합니다.
         *
         * 실패한 요청에서는 권한 변경 이벤트 및
         * 인증 무효화 이벤트를 발행하지 않습니다.
         */
        if (updateResult.count !== 1) {
            throw new Error(
                "ACCOUNT_STATUS_CONFLICT"
            );
        }

        /**
         * 인증 무효화 이벤트 발행용 인증 버전 생성
         *
         * 조건부 UPDATE에서 기존 인증 버전이
         * 일치하는 경우에만 인증 버전을 증가시켰으므로
         * 별도의 DB 조회 없이 변경된 인증 버전을
         * 계산하여 반환할 수 있습니다.
         *
         * 계정 활성화 시에는 인증 무효화 이벤트를
         * 발행하지 않으므로 null을 반환합니다.
         */
        const invalidatedAuthVersion =
            shouldInvalidateAuth
                ? targetUser.auth_version + 1
                : null;

        /**
         * 사용자 계정 수정 결과 반환
         *
         * - 수정된 사용자 정보 반환
         * - 실제 계정 상태 변경 여부를 true로 반환
         * - 인증 무효화 이벤트 발행용 인증 버전 반환
         *
         * 조건부 UPDATE에서 변경된 계정 상태와
         * 변경 일시를 사용하여 반환 데이터를 구성합니다.
         *
         * 기존 API 사용자 정보 반환 구조를 유지하며,
         * 내부 인증 버전은 user 객체에 포함하지 않습니다.
         *
         * Redis Pub/Sub 이벤트 발행은
         * DB 트랜잭션 내부에서 수행하지 않습니다.
         *
         * 트랜잭션이 정상적으로 완료된 이후
         * API에서 실제 상태 변경 여부를 확인하여
         * 수정 대상 사용자에게만 권한 변경
         * 이벤트를 발행합니다.
         *
         * invalidatedAuthVersion이 null이 아닌 경우
         * 기존 로그인 세션 무효화 이벤트도 발행합니다.
         *
         * 계정이 비활성화된 사용자는 인증 무효화
         * 이벤트를 통해 기존 로그인 세션을 종료합니다.
         *
         * 이벤트를 수신하지 못하더라도
         * 서버의 계정 활성 상태 및 인증 버전 검사를 통해
         * 기존 JWT를 사용한 업무 API 접근을 차단합니다.
         *
         * 이후 계정이 다시 활성화되더라도
         * 기존 인증 버전으로 발급된 JWT는
         * 유효한 인증으로 처리하지 않습니다.
         */
        return {
            user: {
                user_id: targetUser.user_id,
                employee_id: targetUser.employee_id,
                login_id: targetUser.login_id,
                is_active: isActive,
                update_dt: updateDt,
            },
            isStatusChanged: true,
            invalidatedAuthVersion,
        };
    });
}

/**
 * 관리자 계정 잠금 해제
 *
 * - 시스템 관리 접근 권한 및 요청자의 인증 버전 재검증
 * - 직접 부여된 시스템 ADMIN 계정 보호 (역할 사용 여부 무관)
 * - 활성/비활성 여부와 독립적으로 잠금 해제
 * - 이미 해제되었거나 만료된 잠금은 변경하지 않음
 * - 마지막 로그인 실패 일시 및 기존 인증 버전 유지
 * - 변경자 사원 ID 및 변경 일시 기록
 * - 인증 무효화 및 권한 변경 이벤트 발행 대상 아님
 *
 * @param userId 잠금 해제 대상 사용자 ID
 * @param authenticatedUserId 인증된 요청자 사용자 ID
 * @param authenticatedAuthVersion 요청 당시 인증 버전
 */
export async function unlockUserAccount(
    userId: number,
    authenticatedUserId: number,
    authenticatedAuthVersion: number
) {
    // MySQL signed INT 및 인증 버전 범위 검증
    if (
        !Number.isSafeInteger(userId) || userId <= 0 ||
        userId > 2147483647 ||
        !Number.isSafeInteger(authenticatedUserId) ||
        authenticatedUserId <= 0 || authenticatedUserId > 2147483647 ||
        !Number.isSafeInteger(authenticatedAuthVersion) ||
        authenticatedAuthVersion < 0 || authenticatedAuthVersion > 2147483647
    ) {
        throw new Error("ACCOUNT_UNLOCK_INVALID_INPUT");
    }

    return prisma.$transaction(async (tx) => {
        /**
         * 기존 관리자 권한 변경과 동일한 공통 잠금 사용
         * ADMIN 역할 → 사용자 행 순서로 잠금을 획득합니다.
         * 요청자와 대상자가 동일하면 한 번만 잠급니다.
         * 사용자 ID 오름차순으로 잠가 잠금 순서 역전 위험을 줄입니다.
         */
        await lockAdminRole(tx);
        const userIds = [...new Set([userId, authenticatedUserId])]
            .sort((a, b) => a - b);

        for (const id of userIds) {
            await tx.$queryRaw<{ user_id: number }[]>`
                SELECT user_id FROM users
                WHERE user_id = ${id}
                FOR UPDATE
            `;
        }

        /**
         * 요청자의 최신 인증 정보 확인
         * 기존 로그인 세션은 계정 잠금만으로 무효화하지 않으므로
         * 요청자 is_locked 여부는 검사하지 않습니다.
         */
        const actor = await tx.users.findUnique({
            where: { user_id: authenticatedUserId },
            select: {
                employee_id: true,
                is_active: true,
                auth_version: true,
                password_change_required: true,
            },
        });

        if (!actor || !actor.is_active || actor.password_change_required ||
            actor.auth_version !== authenticatedAuthVersion) {
            throw new Error("ACCOUNT_UNLOCK_UNAUTHORIZED");
        }

        // 기존 시스템 관리 정책을 동일한 트랜잭션에서 재검증합니다.
        const access = await getSystemManagementAccess(authenticatedUserId, tx);
        if (!access.canAccessSystemManagement) {
            throw new Error("ACCOUNT_UNLOCK_FORBIDDEN");
        }

        const target = await tx.users.findUnique({
            where: { user_id: userId },
            select: {
                user_id: true,
                is_locked: true,
                lock_expire_dt: true,
                user_roles: {
                    select: {
                        roles: {
                            select: { role_code: true, is_system: true },
                        },
                    },
                },
            },
        });

        if (!target) {
            throw new Error("ACCOUNT_UNLOCK_NOT_FOUND");
        }

        // 비활성 ADMIN 역할도 보호 대상으로 분류합니다.
        const isProtectedAdmin = target.user_roles.some(
            ({ roles }) => roles.role_code === "ADMIN" && roles.is_system
        );
        if (isProtectedAdmin && !access.isAdmin) {
            throw new Error("ACCOUNT_UNLOCK_ADMIN_PROTECTED");
        }

        /**
         * 행 잠금 획득 이후의 시각으로 유효한 잠금인지 확인합니다.
         * 만료된 일시적 잠금은 로그인 시 자동 초기화되므로
         * 관리자 요청으로 감사 컬럼을 변경하지 않습니다.
         */
        const now = new Date();
        if (!target.is_locked || (target.lock_expire_dt !== null &&
            target.lock_expire_dt.getTime() <= now.getTime())) {
            throw new Error("ACCOUNT_UNLOCK_NOT_LOCKED");
        }

        /**
         * 잠금 관련 네 개 컬럼만 초기화합니다.
         * last_login_fail_dt, last_login_dt, is_active,
         * password_change_required, auth_version은 유지합니다.
         * 감사 컬럼에는 요청자의 사원 ID를 기록합니다.
         */
        await tx.users.update({
            where: { user_id: target.user_id },
            data: {
                login_fail_count: 0,
                is_locked: false,
                locked_dt: null,
                lock_expire_dt: null,
                update_user: actor.employee_id,
                update_dt: now,
            },
        });

        return { userId: target.user_id, isUnlocked: true };
    });
}

/**
 * 회원가입 로그인 ID 중복 확인
 *
 * - 로그인 ID 유효성 검사
 * - 기존 사용자 로그인 ID 중복 확인
 * - 다른 사원의 사번과 중복 여부 확인
 * - 본인의 사번은 로그인 ID로 사용 가능
 *
 * @param employeeId 최초 로그인 사원 ID
 * @param loginId 확인할 로그인 ID
 */
export async function checkLoginIdAvailability(
    employeeId: number,
    loginId: string
) {
    /**
     * 로그인 ID 정규화
     *
     * - 영문 대문자를 소문자로 변환
     */
    const normalizedLoginId = normalizeLoginId(loginId);

    /**
     * 로그인 ID 유효성 검사
     *
     * - 4~20자
     * - 영문 소문자 및 숫자만 허용
     */
    if (!validateLoginId(normalizedLoginId)) {
        return {
            available: false,
            message: LOGIN_ID_VALIDATION_MESSAGE,
        };
    }

    /**
     * 기존 사용자 로그인 ID 중복 확인
     */
    const existingUser = await prisma.users.findUnique({
        where: {
            login_id: normalizedLoginId,
        },
        select: {
            user_id: true,
        },
    });

    if (existingUser) {
        return {
            available: false,
            message: "이미 사용 중인 아이디입니다.",
        };
    }

    /**
     * 다른 사원의 사번과 중복 여부 확인
     *
     * - 최초 로그인 시 사번을 사용하므로
     *   다른 사원의 사번과 충돌하는 아이디는 사용 제한
     */
    const existingEmployee = await prisma.employees.findUnique({
        where: {
            employee_number: normalizedLoginId,
        },
        select: {
            employee_id: true,
        },
    });

    if (
        existingEmployee &&
        existingEmployee.employee_id !== employeeId
    ) {
        return {
            available: false,
            message: "사용할 수 없는 아이디입니다.",
        };
    }

    /**
     * 로그인 ID 사용 가능
     */
    return {
        available: true,
        message: "사용 가능한 아이디입니다.",
    };
}
