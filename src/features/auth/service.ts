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