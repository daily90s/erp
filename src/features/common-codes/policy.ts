import {
    COMMON_CODE_SEEDS,
} from "./constants";

/**
 * 시스템 관리 영역에 배치되는 공통코드 메뉴 및 상세 권한.
 */
export const COMMON_CODE_MENU = "SYS_COMMON_CODE";
/**
 * 공통코드 관리 상세 기능 권한
 */
export const COMMON_CODE_PERMISSIONS = {
    READ: "SYS_COMMON_CODE_READ",
    CREATE: "SYS_COMMON_CODE_CREATE",
    UPDATE: "SYS_COMMON_CODE_UPDATE",
    DELETE: "SYS_COMMON_CODE_DELETE",
} as const;

/**
 * 내장 그룹은 키 변경, 신규 값 추가, 삭제, 비활성화를 허용하지 않는다.
 * 신규 업무 값은 해당 기능 개발과 검증이 완료된 후 seed에 추가한다.
 */
export function isProtectedGroup(
    group: string
): boolean {
    return COMMON_CODE_SEEDS.some(item => item.code === group);
}

/**
 * 실제 실행 로직에서 지원하는 키인지 확인한다. DB에 임의로 삽입한 값은 실행에 사용하지 않는다.
 */
export function isBuiltinCode(
    group: string,
    code: string
): boolean {
    return COMMON_CODE_SEEDS.some(item =>
        item.code === group &&
        item.items.some(pair => pair[0] === code)
    );
}
