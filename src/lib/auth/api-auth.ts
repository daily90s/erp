import { cookies } from "next/headers";

import {
    verifyAccessToken,
    verifyPasswordChangeToken,
} from "@/lib/auth/jwt";

import type {
    VerifiedAuthPayload,
} from "@/lib/auth/jwt";

import { prisma } from "@/lib/database/prisma";
import { setRequestUserId } from "@/lib/logging/request-context";

/**
 * JWT 인증 목적에 따른 사용자 인증 유형
 */
type AuthenticationType =
    | "NORMAL"
    | "PASSWORD_CHANGE_REQUIRED";

/**
 * JWT 검증 이후 공통 DB 사용자 인증 검사
 *
 * - 사용자 존재 여부 확인
 * - 사용자 활성 상태 확인
 * - 사용자 식별 정보 일치 여부 확인
 * - JWT 및 DB 인증 버전 일치 여부 확인
 * - 강제 비밀번호 변경 상태 확인
 * - 인증된 사용자 정보 및 JWT 만료 시간 반환
 *
 * 정식 로그인 및 강제 비밀번호 변경 인증에서
 * 공통으로 사용하는 내부 함수입니다.
 */
async function authenticateUserPayload(
    payload: VerifiedAuthPayload,
    authenticationType: AuthenticationType
) {

    const user = await prisma.users.findUnique({
        where: {
            user_id: payload.userId,
        },
        select: {
            user_id: true,
            employee_id: true,
            login_id: true,
            is_active: true,
            auth_version: true,
            password_change_required: true,
        },
    });

    // 사용자 존재 여부 및 활성 상태 확인
    if (!user || !user.is_active) {
        return null;
    }

    // 사용자 식별 정보 일치 여부 확인
    if (
        user.employee_id !== payload.employeeId ||
        user.login_id !== payload.loginId
    ) {
        return null;
    }

    // JWT 및 DB 인증 버전 일치 여부 확인
    if (payload.authVersion !== user.auth_version) {
        return null;
    }

    /**
     * 인증 목적과 강제 비밀번호 변경 상태 확인
     *
     * - 정식 로그인: 강제 변경 대상이 아닌 사용자
     * - 강제 변경 인증: 강제 변경 대상 사용자
     *
     * JWT가 정상적으로 발급되었더라도 현재 DB 상태와
     * 인증 목적이 일치하지 않으면 인증을 허용하지 않습니다.
     */
    const requiresPasswordChange =
        authenticationType === "PASSWORD_CHANGE_REQUIRED";

    if (
        user.password_change_required !==
        requiresPasswordChange
    ) {
        return null;
    }

    // DB 조회 과정에서 JWT가 만료되었는지 확인
    if (payload.expiresAt <= Date.now()) {
        return null;
    }

    // JWT 및 DB 인증을 모두 통과한 요청자만 로그 문맥에 등록합니다.
    setRequestUserId(user.user_id);

    return {
        userId: user.user_id,
        employeeId: user.employee_id,
        loginId: user.login_id,
        authVersion: user.auth_version,
        expiresAt: payload.expiresAt,
    };
}

/**
 * JWT 기반 정식 로그인 사용자 인증 검사
 *
 * API, Proxy, 서버 페이지 및 SSE에서
 * 공통으로 사용하는 사용자 인증 함수입니다.
 *
 * 강제 비밀번호 변경 대상 사용자는
 * 일반 업무 인증을 허용하지 않습니다.
 */
export async function authenticateAccessToken(
    token: string | undefined
) {

    if (!token) {
        return null;
    }

    const payload = await verifyAccessToken(token);

    if (!payload) {
        return null;
    }

    return authenticateUserPayload(
        payload,
        "NORMAL"
    );
}

/**
 * 강제 비밀번호 변경 전용 사용자 인증 검사
 *
 * - 강제 비밀번호 변경 전용 JWT 검증
 * - 사용자 계정 및 인증 버전 확인
 * - 강제 비밀번호 변경 대상 여부 확인
 *
 * 일반 업무 API 및 페이지 인증에는 사용하지 않습니다.
 */
export async function authenticatePasswordChangeToken(
    token: string | undefined
) {

    if (!token) {
        return null;
    }

    const payload =
        await verifyPasswordChangeToken(token);

    if (!payload) {
        return null;
    }

    return authenticateUserPayload(
        payload,
        "PASSWORD_CHANGE_REQUIRED"
    );
}

/**
 * API 공통 정식 로그인 인증 검사
 *
 * 기존 access_token 쿠키만 사용합니다.
 */
export async function getAuthenticatedUser() {

    const cookieStore = await cookies();

    const token =
        cookieStore.get("access_token")?.value;

    return authenticateAccessToken(token);
}

/**
 * 강제 비밀번호 변경 전용 인증 검사
 *
 * password_change_token 쿠키만 사용하며
 * 일반 업무 인증과 분리합니다.
 */
export async function getPasswordChangeAuthenticatedUser() {

    const cookieStore = await cookies();

    const token =
        cookieStore.get("password_change_token")?.value;

    return authenticatePasswordChangeToken(token);
}
