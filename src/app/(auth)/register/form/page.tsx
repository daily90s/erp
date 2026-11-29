import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
    verifyAccessToken,
    verifyInitialLoginToken,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
    getVerifiedIdentitySession,
} from "@/features/identity-verification/service";
import RegisterForm from "./RegisterForm";

/**
 * 회원가입 정보 입력 페이지
 *
 * - 기존 정식 로그인 사용자 접근 제한
 * - 최초 로그인 전용 JWT 검증
 * - 본인인증 완료 세션 검증
 * - 최초 로그인 사원과 본인인증 사원 일치 여부 확인
 * - 본인인증을 완료한 미가입 사원만 접근 허용
 * - 검증된 사원 정보를 회원가입 컴포넌트에 전달
 */
export default async function RegisterFormPage() {
    const cookieStore = await cookies();

    /**
     * 기존 정식 로그인 상태 확인
     */
    const token = cookieStore.get("access_token")?.value;

    if (token) {
        const payload = await verifyAccessToken(token);

        if (payload) {
            const user = await prisma.users.findUnique({
                where: {
                    user_id: payload.userId,
                },
                select: {
                    is_active: true,
                },
            });

            if (user?.is_active) {
                redirect("/");
            }
        }
    }

    /**
     * 최초 로그인 전용 JWT 조회
     */
    const initialLoginToken =
        cookieStore.get("initial_login_token")?.value;

    // 최초 로그인 세션 존재 여부 확인
    if (!initialLoginToken) {
        redirect("/login");
    }

    /**
     * 최초 로그인 전용 JWT 검증
     */
    const initialLoginPayload =
        await verifyInitialLoginToken(initialLoginToken);

    // 최초 로그인 인증 정보 유효성 확인
    if (!initialLoginPayload) {
        redirect("/login");
    }

    /**
     * 본인인증 세션 토큰 조회
     */
    const sessionToken =
        cookieStore.get("identity_session")?.value;

    // 본인인증 세션이 없는 경우
    if (!sessionToken) {
        redirect("/register");
    }

    /**
     * 본인인증 완료 세션 조회 및 검증
     *
     * - 최초 로그인 사원 ID 일치 여부 확인
     * - 본인인증 완료 상태 확인
     * - 인증 만료 및 사용 여부 확인
     * - 사원의 회원가입 가능 여부 확인
     */
    const verifiedSession =
        await getVerifiedIdentitySession(
            sessionToken,
            initialLoginPayload.employeeId
        );

    // 유효하지 않은 본인인증 세션
    if (!verifiedSession) {
        redirect("/register");
    }

    /**
     * 최초 로그인 사번 일치 여부 확인
     */
    if (
        verifiedSession.employeeNumber !==
        initialLoginPayload.employeeNumber
    ) {
        redirect("/login");
    }

    /**
     * 회원가입 정보 입력 화면
     *
     * - 서버에서 검증된 사원 정보 전달
     * - 사번, 성명, 생년월일, 소속 부서 표시
     * - 기존 등록된 휴대전화 번호 표시
     * - 사원 정보는 읽기 전용으로 처리
     */
    return (
        <RegisterForm
            employeeNumber={verifiedSession.employeeNumber}
            employeeName={verifiedSession.employeeName}
            birthDate={verifiedSession.birthDate}
            departmentName={verifiedSession.departmentName}
            mobilePhone={verifiedSession.mobilePhone}
        />
    );
}