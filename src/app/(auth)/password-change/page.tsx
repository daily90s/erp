import { redirect } from "next/navigation";
import { getPasswordChangeAuthenticatedUser } from "@/lib/auth/api-auth";
import PasswordChangeForm from "./PasswordChangeForm";

/**
 * 강제 비밀번호 변경 페이지
 *
 * - 관리자에 의해 비밀번호가 초기화된 사용자 대상
 * - 강제 비밀번호 변경 전용 JWT 인증 검사
 * - 유효하지 않은 인증 정보는 로그인 화면으로 이동
 * - 비밀번호 변경 완료 후 변경된 비밀번호로 재로그인
 *
 * 정식 로그인 사용자 인증과 분리하여 처리하며,
 * ERP 업무 화면 및 공통 AuthProvider에 의존하지 않습니다.
 */
export default async function PasswordChangePage() {

    /**
     * 강제 비밀번호 변경 전용 사용자 인증
     *
     * - JWT 서명 및 만료 여부 확인
     * - 강제 비밀번호 변경 전용 토큰 유형 확인
     * - 사용자 존재 여부 및 활성 상태 확인
     * - JWT와 DB의 인증 버전 일치 여부 확인
     * - 비밀번호 변경 필요 상태 확인
     */
    const user =
        await getPasswordChangeAuthenticatedUser();

    /**
     * 유효하지 않은 인증 정보 처리
     *
     * 주소창을 통한 직접 접근 및 만료된
     * 인증 정보를 이용한 접근을 차단합니다.
     */
    if (!user) {
        redirect("/login");
    }

    return <PasswordChangeForm />;
}