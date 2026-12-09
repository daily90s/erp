import {
    NextRequest,
    NextResponse,
} from "next/server";

import {
    getMenuCodeByPath,
    normalizeMenuPath,
} from "@/lib/menu-path";

import {
    checkPagePermission,
} from "@/lib/page-permission";

/**
 * 로그인 인증 및 메뉴 접근 권한 검사 제외 페이지
 */
const PUBLIC_PAGE_PATHS = new Set([
    "/login",
    "/register",
    "/register/form",
    "/register/complete",
]);

/**
 * 접근 권한 검사 제외 정적 리소스
 */
const PUBLIC_FILE_PATHS = new Set([
    "/favicon.ico",
    "/file.svg",
    "/globe.svg",
    "/next.svg",
    "/vercel.svg",
    "/window.svg",
]);

/**
 * 인증 및 메뉴 접근 권한 검사 제외 여부 확인
 */
function isPublicPath(
    pathname: string
): boolean {

    // 로그인 및 회원가입 페이지
    if (PUBLIC_PAGE_PATHS.has(pathname)) {
        return true;
    }

    // 약관 상세 페이지
    if (/^\/terms\/[^/]+$/.test(pathname)) {
        return true;
    }

    // 공개 정적 리소스
    if (PUBLIC_FILE_PATHS.has(pathname)) {
        return true;
    }

    return false;
}

/**
 * ERP 공통 서버 접근 제어
 *
 * 1. 요청 URL 정규화
 * 2. 공개 페이지 및 정적 리소스 제외
 * 3. DB 기반 메뉴 코드 조회
 * 4. JWT 및 사용자 활성 상태 확인
 * 5. 메뉴 접근 권한 확인
 * 6. 접근 허용 또는 차단
 *
 * API 요청은 각 API의 공통 인증 및
 * 상세 기능 권한 검사에서 처리합니다.
 */
export async function proxy(
    request: NextRequest
) {

    // 요청 URL 정규화
    const pathname = normalizeMenuPath(
        request.nextUrl.pathname
    );

    // 공개 페이지 및 정적 리소스 접근 허용
    if (isPublicPath(pathname)) {
        return NextResponse.next();
    }

    try {

        /**
         * DB 기반 메뉴 코드 조회
         *
         * Registry를 사용하지 않습니다.
         */
        const menuCode =
            await getMenuCodeByPath(pathname);

        // 등록되지 않은 업무 페이지 접근 차단
        if (!menuCode) {
            return new NextResponse(
                "Not Found",
                {
                    status: 404,
                }
            );
        }

        // 사용자 인증 JWT 추출
        const token =
            request.cookies.get(
                "access_token"
            )?.value;

        // 공통 페이지 접근 권한 검사
        const result =
            await checkPagePermission(
                menuCode,
                token
            );

        // 메뉴 접근 권한 보유
        if (result.success) {
            return NextResponse.next();
        }

        /**
         * 인증 실패 또는 메뉴 접근 권한 부족
         */
        if (result.redirectPath !== null) {

            const redirectUrl = new URL(
                result.redirectPath,
                request.url
            );

            // 동일 페이지 반복 이동 방지
            if (
                normalizeMenuPath(
                    redirectUrl.pathname
                ) === pathname
            ) {
                return new NextResponse(
                    "Not Found",
                    {
                        status: 404,
                    }
                );
            }

            return NextResponse.redirect(
                redirectUrl
            );
        }

        // 대시보드 접근 권한도 없는 경우
        return new NextResponse(
            "Not Found",
            {
                status: 404,
            }
        );

    } catch (error) {

        // DB 조회 및 권한 검사 오류 발생 시 접근 차단
        console.error(
            "페이지 접근 권한 검사 실패:",
            error
        );

        return new NextResponse(
            "Internal Server Error",
            {
                status: 500,
            }
        );
    }
}

/**
 * Proxy 적용 경로 설정
 *
 * - API 요청 제외
 * - Next.js 내부 정적 리소스 제외
 * - Next.js 이미지 최적화 요청 제외
 */
export const config = {
    matcher: [
        "/((?!api(?:/|$)|_next/static(?:/|$)|_next/image(?:/|$)).*)",
    ],
};