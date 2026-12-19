import {
    EMPLOYMENT_STATUS,
} from "@/features/common-codes/constants";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyInitialLoginToken } from "@/lib/auth/jwt";
import { authenticateAccessToken } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/database/prisma";
import IdentityVerificationForm from "./IdentityVerificationForm";

/**
 * 회원가입 본인인증 페이지
 *
 * - 이미 가입한 로그인 사용자는 ERP 메인 화면으로 이동
 * - 최초 로그인 전용 JWT 검증
 * - 사원의 재직 상태 및 회원가입 여부 확인
 * - 최초 로그인 인증에 성공한 사원만 접근 허용
 */
export default async function RegisterPage() {
    const cookieStore = await cookies();

    /**
     * 기존 정식 로그인 상태 확인
     *
     * 공통 사용자 인증 함수를 사용하여
     * JWT 및 사용자 활성 상태와 인증 버전을 검증합니다.
     */
    const token = cookieStore.get("access_token")?.value;

    const user = await authenticateAccessToken(token);

    if (user) {
        redirect("/");
    }

    /**
     * 최초 로그인 전용 JWT 조회
     */
    const initialLoginToken =
        cookieStore.get("initial_login_token")?.value;

    // 최초 로그인 세션이 없는 경우
    if (!initialLoginToken) {
        redirect("/login");
    }

    /**
     * 최초 로그인 전용 JWT 검증
     */
    const initialLoginPayload =
        await verifyInitialLoginToken(initialLoginToken);

    // 최초 로그인 인증 정보가 유효하지 않은 경우
    if (!initialLoginPayload) {
        redirect("/login");
    }

    /**
     * 최초 로그인 사원 정보 조회
     */
    const employee = await prisma.employees.findUnique({
        where: {
            employee_id: initialLoginPayload.employeeId,
        },
        select: {
            employee_id: true,
            employee_number: true,
            employment_status: true,
            registered_yn: true,
            users: {
                select: {
                    user_id: true,
                },
            },
        },
    });

    /**
     * 최초 로그인 사원의 회원가입 가능 여부 검증
     */
    if (
        !employee ||
        employee.employee_number !== initialLoginPayload.employeeNumber ||
        // 재직 여부는 고정 영문 코드로 판단
        employee.employment_status !== EMPLOYMENT_STATUS.EMPLOYED ||
        employee.registered_yn !== "N" ||
        employee.users !== null
    ) {
        redirect("/login");
    }

    /**
     * 본인인증 화면 출력
     */
    return <IdentityVerificationForm />;
}
