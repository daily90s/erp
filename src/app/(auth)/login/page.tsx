import { redirect } from "next/navigation";
import {
    getAuthenticatedUser,
    getPasswordChangeAuthenticatedUser,
} from "@/lib/auth/api-auth";
import LoginForm from "./LoginForm";

/**
 * 로그인 페이지
 *
 * - 공통 사용자 인증 검사
 * - 정식 로그인 사용자는 ERP 메인 화면으로 이동
 * - 강제 비밀번호 변경 인증 사용자는 변경 화면으로 이동
 * - 유효하지 않은 인증 정보는 로그인 화면 출력
 */
export default async function LoginPage() {

    /**
     * 기존 정식 로그인 상태 확인
     *
     * - JWT 서명 및 만료 여부 확인
     * - 사용자 존재 여부 및 활성 상태 확인
     * - JWT와 DB의 인증 버전 일치 여부 확인
     * - 강제 비밀번호 변경 대상 여부 확인
     */
    const user = await getAuthenticatedUser();

    // 이미 정식 로그인한 사용자는 ERP 메인 화면으로 이동
    if (user) {
        redirect("/");
    }

    /**
     * 강제 비밀번호 변경 전용 인증 상태 확인
     *
     * 전용 인증이 유효한 상태에서 로그인 페이지에
     * 다시 접근하면 비밀번호 변경 화면으로 이동합니다.
     */
    const passwordChangeUser =
        await getPasswordChangeAuthenticatedUser();

    if (passwordChangeUser) {
        redirect("/password-change");
    }

    return <LoginForm />;
}