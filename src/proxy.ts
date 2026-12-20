import {
    NextRequest,
    NextResponse,
} from "next/server";

import {
    getMenuCodeByPath,
    normalizeMenuPath,
} from "@/lib/menus/path";

import {
    checkPagePermission,
} from "@/lib/permissions/page-permission";

import {
    authenticateAccessToken,
    authenticatePasswordChangeToken,
} from "@/lib/auth/api-auth";

import {
    isAuthenticatedPagePath,
} from "@/lib/permissions/page-access-policy";

import { logger } from "@/lib/logging/logger";

/**
 * 로그인 인증 및 메뉴 접근 권한 검사 제외 페이지
 */
const PUBLIC_PAGE_PATHS = new Set([
    "/login",
    "/register",
    "/register/form",
    "/register/complete",
    "/password-reset",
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

    // 인증 화면 공통 이미지
    "/images/auth/auth-background.png",
    "/images/auth/erp-logo.png",
]);

/**
 * 인증 및 메뉴 접근 권한 검사 제외 여부 확인
 */
function isPublicPath(
    pathname: string
): boolean {

    // 로그인, 회원가입 및 비밀번호 찾기 페이지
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
 * 3. 사용자 인증 JWT 추출
 * 4. 로그인 인증 전용 페이지 접근 검사
 * 5. DB 기반 메뉴 코드 조회
 * 6. JWT 및 사용자 활성 상태 확인
 * 7. 메뉴 접근 권한 확인
 * 8. 접근 허용 또는 차단
 *
 * 로그인 인증 전용 페이지는 별도의 메뉴 접근 권한 없이
 * JWT 및 사용자 활성 상태 확인 후 접근을 허용합니다.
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
         * 강제 비밀번호 변경 전용 인증 쿠키 조회
         */
        const passwordChangeToken =
            request.cookies.get(
                "password_change_token"
            )?.value;

        /**
         * 강제 비밀번호 변경 전용 페이지 접근 검사
         *
         * 정식 로그인 인증 및 메뉴 접근 권한과 분리하며,
         * 강제 비밀번호 변경 전용 인증만 허용합니다.
         */
        if (pathname === "/password-change") {

            const user =
                await authenticatePasswordChangeToken(
                    passwordChangeToken
                );

            if (!user) {
                return NextResponse.redirect(
                    new URL("/login", request.url)
                );
            }

            return NextResponse.next();
        }

        /**
         * 강제 비밀번호 변경 대상 사용자 접근 제한
         *
         * 강제 변경 대상 사용자가 업무 페이지에
         * 접근하는 경우 비밀번호 변경 화면으로 이동합니다.
         */
        if (passwordChangeToken) {

            const user =
                await authenticatePasswordChangeToken(
                    passwordChangeToken
                );

            if (user) {
                return NextResponse.redirect(
                    new URL("/password-change", request.url)
                );
            }
        }

        // 사용자 인증 JWT 추출
        const token =
            request.cookies.get(
                "access_token"
            )?.value;

        /**
         * 로그인 인증 전용 페이지 접근 검사
         *
         * 내 정보 화면과 같이 모든 로그인 사용자가
         * 접근할 수 있어야 하는 페이지를 처리합니다.
         *
         * DB 메뉴 코드 및 메뉴 접근 권한은 검사하지 않으며
         * JWT 검증과 사용자 활성 상태 확인은 반드시 수행합니다.
         */
        if (isAuthenticatedPagePath(pathname)) {

            // 공통 사용자 인증 검사
            const user =
                await authenticateAccessToken(token);

            // 인증되지 않았거나 비활성화된 사용자
            if (!user) {
                return NextResponse.redirect(
                    new URL("/login", request.url)
                );
            }

            // 로그인 인증 전용 페이지 접근 허용
            return NextResponse.next();
        }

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
        logger.error("페이지 접근 권한 검사 실패", error, { module: "PROXY" });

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