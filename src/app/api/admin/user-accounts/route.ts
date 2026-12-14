import { NextResponse } from "next/server";
import { getUsers } from "@/features/users/service";
import { requireSystemManagement } from "@/lib/api-permission";

/**
 * 관리자 전용 계정 목록 조회 API
 *
 * GET /api/admin/user-accounts
 *
 * - 관리자 도구의 계정 관리 화면에서 사용
 * - ADMIN 또는 유효한 시스템 관리 담당자 접근 가능
 * - 기존 사용자 목록 조회 서비스 재사용
 * - 활성 및 비활성 사용자 계정 모두 조회
 * - 연결된 사원 및 소속 부서 정보 포함
 * - 직접 부여된 사용자 권한 정보 포함
 * - 마지막 로그인 일시 및 계정 생성 일시 포함
 * - 비밀번호 해시 및 인증 버전은 반환하지 않음
 *
 * 기존 GET /api/users API와 조회 서비스를 공유하지만,
 * API 접근 권한은 관리자 전용으로 별도 관리한다.
 */
export async function GET() {
    try {
        /**
         * 공통 인증 및 관리자 권한 검사
         *
         * 1. JWT 유효성 검증
         * 2. DB 사용자 계정 활성 상태 검증
         * 3. 인증 버전 및 인증 유형 검증
         * 4. 시스템 관리 접근 권한 확인
         * 5. 인증 실패 시 HTTP 401 반환
         * 6. 관리자 권한 부족 시 HTTP 403 반환
         */
        const auth = await requireSystemManagement();

        if (!auth.success) {
            return auth.response;
        }

        /**
         * 사용자 계정 목록 조회
         *
         * - 기존 getUsers() 서비스 재사용
         * - 활성 및 비활성 계정 모두 포함
         * - 사용자 ID 기준 내림차순 정렬
         * - 사원 및 소속 부서 정보 포함
         * - 직접 부여된 권한 정보 포함
         *
         * 비밀번호 해시 및 인증 버전 등
         * 불필요한 인증 관련 정보는 조회하지 않는다.
         */
        const users = await getUsers();

        /**
         * 관리자 계정 목록 조회 성공 응답
         *
         * - 기존 사용자 목록 조회 API와 동일한 응답 구조
         * - 관리자 계정 정보의 캐시 저장 방지
         */
        return NextResponse.json(
            {
                success: true,
                data: users,
            },
            {
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );
    } catch (error) {
        /**
         * 관리자 계정 목록 조회 오류 처리
         *
         * - 상세 오류는 서버 콘솔에 기록
         * - 클라이언트에는 일반화된 오류 메시지 반환
         * - 내부 시스템 및 데이터베이스 정보 노출 방지
         */
        console.error("관리자 계정 목록 조회 실패:", error);

        return NextResponse.json(
            {
                success: false,
                message: "계정 목록 조회 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}
