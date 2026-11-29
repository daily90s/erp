import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

/**
 * 사용자 로그인 인증
 *
 * @param loginId 로그인 아이디
 * @param password 입력한 비밀번호
 * @returns 인증된 사용자 정보 또는 null
 */
export async function authenticateUser(
    loginId: string,
    password: string
) {
    const user = await prisma.users.findUnique({
        where: {
            login_id: loginId,
        },
        select: {
            user_id: true,
            employee_id: true,
            login_id: true,
            password_hash: true,
            is_active: true,
        },
    });

    // 사용자 존재 여부 및 계정 활성화 확인
    if (!user || !user.is_active) {
        return null;
    }

    // 입력한 비밀번호와 저장된 해시 비교
    const isPasswordValid = await bcrypt.compare(
        password,
        user.password_hash
    );

    if (!isPasswordValid) {
        return null;
    }

    // 비밀번호 해시는 반환하지 않음
    return {
        userId: user.user_id,
        employeeId: user.employee_id,
        loginId: user.login_id,
    };
}

/**
 * 최초 로그인 사원 인증
 *
 * - 사번으로 사원 정보 조회
 * - 재직 상태 확인
 * - 회원가입 여부 확인
 * - 기존 사용자 계정 존재 여부 확인
 * - 생년월일 6자리 + !@# 초기 비밀번호 검증
 *
 * @param employeeNumber 사번
 * @param password 입력한 초기 비밀번호
 * @returns 인증된 사원 정보 또는 null
 */
export async function authenticateInitialEmployee(
    employeeNumber: string,
    password: string
) {
    // 사번으로 사원 정보 조회
    const employee = await prisma.employees.findUnique({
        where: {
            employee_number: employeeNumber,
        },
        select: {
            employee_id: true,
            employee_number: true,
            employee_name: true,
            birth_date: true,
            employment_status: true,
            registered_yn: true,
            users: {
                select: {
                    user_id: true,
                },
            },
        },
    });

    // 사원 존재 여부 확인
    if (!employee) {
        return null;
    }

    // 재직 상태 확인
    if (employee.employment_status !== "재직") {
        return null;
    }

    // 회원가입 여부 확인
    if (employee.registered_yn !== "N") {
        return null;
    }

    // 기존 사용자 계정 존재 여부 확인
    if (employee.users !== null) {
        return null;
    }

    // 생년월일 등록 여부 확인
    if (!employee.birth_date) {
        return null;
    }

    // 생년월일을 YYMMDD 형식으로 변환
    const birthDate = employee.birth_date
        .toISOString()
        .slice(2, 10)
        .replace(/-/g, "");

    // 초기 비밀번호 생성
    const initialPassword = `${birthDate}!@#`;

    // 초기 비밀번호 일치 여부 확인
    if (password !== initialPassword) {
        return null;
    }

    // 최초 로그인 인증 사원 정보 반환
    return {
        employeeId: employee.employee_id,
        employeeNumber: employee.employee_number,
        employeeName: employee.employee_name,
    };
}