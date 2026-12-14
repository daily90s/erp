import { NextResponse } from "next/server";
import { updateUser } from "@/features/users/service";
import { requireSystemManagement } from "@/lib/permissions/api-permission";
import {
    publishPermissionChangedEvent,
    publishAuthInvalidatedEvent,
} from "@/lib/events/event-bus";

/**
 * 관리자 전용 계정 활성화 및 비활성화 API
 *
 * PUT /api/admin/user-accounts/{id}/activation
 *
 * - 관리자 전용 계정 관리 화면에서 사용
 * - ADMIN 또는 유효한 시스템 관리 담당자 접근 가능
 * - 일반 사용자 수정 권한과 별도로 관리
 * - 계정 활성화 여부(is_active)만 변경 허용
 * - 로그인 아이디 및 기타 사용자 정보 변경 불가
 * - 자신의 계정 비활성화 방지
 * - 마지막 활성 관리자 계정 보호
 * - 계정 비활성화 시 기존 사용자 인증 무효화
 * - 계정 상태 변경 시 실시간 권한 변경 이벤트 발행
 *
 * 실제 계정 상태 변경은 공통 updateUser 서비스를 사용한다.
 */
export async function PUT(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {

        /**
         * 관리자 전용 접근 권한 검사
         *
         * - 로그인 사용자 인증 확인
         * - 시스템 관리 접근 권한 확인
         * - 일반 사용자 수정 권한(SYS_USER_UPDATE)만으로 접근 불가
         *
         * 인증 실패: 401 Unauthorized
         * 관리자 권한 없음: 403 Forbidden
         */
        const auth = await requireSystemManagement();

        if (!auth.success) {
            return auth.response;
        }

        const authenticatedUser = auth.user;

        /**
         * URL 경로에서 대상 사용자 ID 추출
         */
        const { id } = await params;

        const userId = Number(id);

        /**
         * 사용자 ID 유효성 검사
         *
         * - 정수만 허용
         * - 0 이하의 값 차단
         * - MySQL INT 최대 범위를 초과하는 값 차단
         */
        if (
            !Number.isInteger(userId) ||
            userId <= 0 ||
            userId > 2147483647
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않은 사용자 ID입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 요청 본문 파싱
         *
         * - JSON 파싱 실패 시 null 반환
         * - 잘못된 요청 본문에 대한 예외 처리
         */
        const body = await request.json().catch(() => null);

        /**
         * 요청 본문 유효성 검사
         *
         * - null 및 빈 요청 차단
         * - 객체가 아닌 데이터 차단
         * - 배열 형태의 요청 차단
         */
        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않은 요청 데이터입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 로그인 아이디 변경 요청 차단
         *
         * - 로그인 아이디는 계정 생성 이후 변경 불가
         * - 관리자 전용 계정 관리에서도 변경 불가
         */
        if (
            Object.prototype.hasOwnProperty.call(
                body,
                "login_id"
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "로그인 아이디는 변경할 수 없습니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 변경 허용 필드 정의
         *
         * - 해당 API는 계정 활성화 여부만 변경 가능
         * - 비밀번호, 권한, 사원 정보 등은 변경 불가
         * - 허용되지 않은 필드가 포함된 요청 차단
         *
         * 관리 유형(ADMIN_ACCOUNT)은 클라이언트에서
         * 전달받지 않고 서버에서 직접 지정한다.
         */
        const allowedFields = ["is_active"];

        const hasInvalidFields = Object.keys(body).some(
            (key) => !allowedFields.includes(key)
        );

        if (hasInvalidFields) {
            return NextResponse.json(
                {
                    success: false,
                    message: "변경할 수 없는 항목이 포함되어 있습니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 계정 활성화 여부 추출
         */
        const { is_active } = body;

        /**
         * 계정 활성화 여부 유효성 검사
         *
         * - boolean 타입만 허용
         * - true: 계정 활성화
         * - false: 계정 비활성화
         * - 문자열 및 숫자 형태의 값 차단
         */
        if (typeof is_active !== "boolean") {
            return NextResponse.json(
                {
                    success: false,
                    message: "유효하지 않은 계정 활성화 상태입니다.",
                },
                { status: 400 }
            );
        }

        /**
         * 자신의 계정 비활성화 방지
         *
         * - 관리자 본인의 계정 비활성화 요청 차단
         * - 불필요한 서비스 호출 및 트랜잭션 실행 방지
         * - 서비스에서도 동일한 보호 정책을 재검증한다.
         */
        if (
            userId === authenticatedUser.userId &&
            !is_active
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "자신의 계정은 비활성화할 수 없습니다.",
                },
                { status: 403 }
            );
        }

        /**
         * 공통 사용자 계정 상태 변경 서비스 호출
         *
         * ADMIN_ACCOUNT:
         * - 관리자 전용 계정 관리 유형
         * - 시스템 관리 접근 권한 재검증
         * - 요청 사용자 계정의 최신 상태 확인
         * - 비밀번호 변경 필요 상태 확인
         * - 관리자 계정 보호
         * - 마지막 활성 관리자 보호
         * - 동시 요청에 대한 데이터 변경 충돌 검사
         * - 실제 변경이 없는 경우 UPDATE 생략
         * - 수정자 사원 ID 및 수정 일시 기록
         * - 비활성화 시 auth_version 증가
         *
         * 반환값:
         * - user: 변경된 사용자 정보
         * - isStatusChanged: 실제 계정 상태 변경 여부
         * - invalidatedAuthVersion: 인증 무효화 버전
         *
         * 인증 무효화가 필요하지 않은 경우
         * invalidatedAuthVersion은 null을 반환한다.
         */
        const {
            user,
            isStatusChanged,
            invalidatedAuthVersion,
        } = await updateUser(
            userId,
            is_active,
            authenticatedUser.userId,
            "ADMIN_ACCOUNT"
        );

        /**
         * 사용자 인증 무효화 이벤트 발행
         *
         * - 활성 계정이 비활성화된 경우에만 발행
         * - 증가된 auth_version을 기준으로 기존 인증 무효화
         * - Redis Pub/Sub을 통해 SSE 연결에 이벤트 전달
         * - 대상 사용자의 기존 로그인 세션 무효화
         *
         * 서비스 트랜잭션이 정상적으로 완료된 이후 발행한다.
         *
         * 이벤트 발행에 실패하더라도 이미 완료된
         * 데이터베이스 변경에는 영향을 주지 않는다.
         *
         * 서버 인증 과정에서는 auth_version 및
         * 계정 활성화 여부를 별도로 검증한다.
         */
        if (invalidatedAuthVersion !== null) {
            try {
                await publishAuthInvalidatedEvent(
                    userId,
                    invalidatedAuthVersion
                );
            } catch (error) {
                console.error(
                    "관리자 계정 상태 변경 인증 무효화 이벤트 발행 실패:",
                    error instanceof Error
                        ? error.name
                        : "UnknownError"
                );
            }
        }

        /**
         * 사용자 권한 변경 이벤트 발행
         *
         * - 실제 계정 상태가 변경된 경우에만 발행
         * - 활성화 및 비활성화 모두 해당
         * - 대상 사용자의 인증 및 권한 정보 갱신 유도
         * - Redis Pub/Sub 및 SSE 기반 실시간 동기화
         *
         * 인증 무효화 이벤트와 독립적으로 처리한다.
         * 하나의 이벤트 발행 실패가 다른 이벤트 발행을
         * 차단하지 않도록 별도의 예외 처리를 적용한다.
         */
        if (isStatusChanged) {
            try {
                await publishPermissionChangedEvent({
                    scope: "USERS",
                    userIds: [userId],
                });
            } catch (error) {
                console.error(
                    "관리자 계정 상태 변경 권한 이벤트 발행 실패:",
                    error instanceof Error
                        ? error.name
                        : "UnknownError"
                );
            }
        }

        /**
         * 계정 상태 변경 성공 응답
         *
         * - 기존 사용자 수정 API와 동일한 응답 구조 유지
         * - 변경된 사용자 정보 반환
         * - 내부 인증 버전 및 이벤트 처리 정보는 반환하지 않음
         */
        return NextResponse.json({
            success: true,
            message: "계정 상태가 수정되었습니다.",
            data: user,
        });

    } catch (error) {

        /**
         * 요청 사용자 인증 상태 변경 처리
         *
         * API 최초 인증 검사 이후 서비스 실행 과정에서
         * 요청 사용자 계정이 비활성화되거나
         * 유효하지 않은 상태로 변경된 경우 처리한다.
         */
        if (
            error instanceof Error &&
            error.message === "유효하지 않은 사용자 계정입니다."
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: error.message,
                },
                { status: 401 }
            );
        }

        /**
         * 대상 사용자 계정 존재 여부 처리
         *
         * - 존재하지 않는 사용자
         * - Prisma P2025 레코드 미존재 오류
         */
        if (
            (
                error instanceof Error &&
                error.message === "존재하지 않는 사용자입니다."
            ) ||
            (
                typeof error === "object" &&
                error !== null &&
                "code" in error &&
                error.code === "P2025"
            )
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: "존재하지 않는 사용자입니다.",
                },
                { status: 404 }
            );
        }

        /**
         * 관리자 권한 및 계정 보호 정책 위반 처리
         *
         * - 관리자 전용 계정 관리 권한 없음
         * - 자신의 계정 비활성화 요청
         * - 관리자 계정 보호 정책 위반
         * - 마지막 활성 관리자 비활성화 요청
         */
        if (
            error instanceof Error &&
            [
                "시스템 관리 권한이 필요합니다.",
                "자신의 계정은 비활성화할 수 없습니다.",
                "관리자 계정은 관리자만 수정할 수 있습니다.",
                "마지막 관리자 계정은 비활성화할 수 없습니다.",
            ].includes(error.message)
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message: error.message,
                },
                { status: 403 }
            );
        }

        /**
         * 계정 상태 변경 충돌 처리
         *
         * - 다른 요청에서 계정 정보가 먼저 변경된 경우
         * - 비밀번호 변경 또는 초기화로 auth_version이
         *   먼저 증가한 경우
         * - 최신 정보를 다시 조회한 후 재시도하도록 안내
         */
        if (
            error instanceof Error &&
            error.message === "ACCOUNT_STATUS_CONFLICT"
        ) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "사용자 정보가 변경되었습니다. 최신 정보를 확인한 후 다시 시도해 주세요.",
                },
                { status: 409 }
            );
        }

        /**
         * 인증 버전 최대 범위 초과 처리
         *
         * - MySQL INT 최대 범위 초과 방지
         * - 인증 버전을 임의로 초기화하지 않음
         * - 내부 오류 정보는 서버 로그에만 기록
         */
        if (
            error instanceof Error &&
            error.message === "ACCOUNT_STATUS_AUTH_VERSION_LIMIT"
        ) {
            console.error(
                "관리자 계정 상태 변경 인증 버전 한도 초과:",
                error.message
            );

            return NextResponse.json(
                {
                    success: false,
                    message: "계정 상태 변경 중 오류가 발생했습니다.",
                },
                { status: 500 }
            );
        }

        /**
         * 기타 서버 내부 오류 처리
         *
         * - 예상하지 못한 서비스 오류
         * - 데이터베이스 연결 및 트랜잭션 오류
         * - 내부 오류 상세 정보는 클라이언트에 노출하지 않음
         */
        console.error(
            "관리자 계정 상태 변경 오류:",
            error instanceof Error
                ? error.name
                : "UnknownError"
        );

        return NextResponse.json(
            {
                success: false,
                message: "계정 상태 변경 중 오류가 발생했습니다.",
            },
            { status: 500 }
        );
    }
}
