import { getAuthCacheVersion } from "@/lib/redis/cache-version";
import { getCachedEffectivePermissions } from "@/features/permissions/effective/cache";

import { getCachedUserProfile } from "./user-profile-service";
import { createAuthCacheReader } from "./cache-read-service";

/**
 * 인증 완료 후 사용하는 서버 공통 캐시 조회 서비스
 *
 * 공통 API 및 페이지 권한 검사와 현재 사용자 조회에 연결합니다.
 * 데이터 버전의 최종 기준은 Redis가 아닌 MySQL입니다.
 * 로그인 인증과 업무 트랜잭션 내부의 직접 권한 조회는 기존대로 유지합니다.
 */
export const authCacheReader = createAuthCacheReader({
    readVersion: getAuthCacheVersion,
    readProfile: getCachedUserProfile,
    readPermissions: getCachedEffectivePermissions,
});
