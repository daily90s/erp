import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/api-auth";
import PasswordResetForm from "./PasswordResetForm";

/**
 * 비밀번호 찾기 페이지
 *
 * - 공통 사용자 인증 검사
 * - 이미 로그인한 사용자는 ERP 메인 화면으로 이동
 * - 비로그인 사용자에게 비밀번호 찾기 화면 출력
 *
 * 로그인한 사용자는 내 정보 화면의
 * 비밀번호 변경 기능을 사용합니다.
 */
export default async function PasswordResetPage() {

    /**
     * 기존 정식 로그인 상태 확인
     *
     * - JWT 서명 및 만료 여부 확인
     * - 사용자 활성 상태 확인
     * - 사용자 인증 버전 일치 여부 확인
     */
    const user = await getAuthenticatedUser();

    // 이미 인증된 사용자는 ERP 메인 화면으로 이동
    if (user) {
        redirect("/");
    }

    return <PasswordResetForm />;
}