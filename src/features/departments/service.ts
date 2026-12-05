import { prisma } from "@/lib/prisma";

/**
 * 부서 목록 조건 조회
 *
 * 부서 코드 또는 부서명에 검색어가 포함된 부서를 조회합니다.
 * 검색어가 없으면 전체 부서를 조회합니다.
 *
 * @param keyword - 부서 코드 또는 부서명 검색어
 * @returns 부서 목록
 */
export async function getDepartments(keyword: string = "") {
    return prisma.departments.findMany({
        // 부서 코드 또는 부서명 검색 조건
        where: keyword
            ? {
                OR: [
                    {
                        department_code: {
                            contains: keyword,
                        },
                    },
                    {
                        department_name: {
                            contains: keyword,
                        },
                    },
                ],
            }
            : undefined,

        // 부서 ID 오름차순 정렬
        orderBy: {
            department_id: "asc",
        },
    });
}

/**
 * 부서 등록
 *
 * 전달받은 부서 정보를 DB에 저장합니다.
 *
 * @param departmentCode - 등록할 부서 코드
 * @param departmentName - 등록할 부서명
 * @param useYn - 부서 사용 여부 (Y: 사용, N: 미사용)
 * @returns 등록된 부서 정보
 */
export async function createDepartment(
    departmentCode: string,
    departmentName: string,
    useYn: "Y" | "N"
) {
    return prisma.departments.create({
        data: {
            department_code: departmentCode,
            department_name: departmentName,
            use_yn: useYn,
        },
    });
}

/**
 * 부서 정보 수정
 *
 * 부서 ID를 기준으로 기존 부서 정보를 찾아
 * 부서 코드, 부서명, 사용 여부를 수정한다.
 *
 * @param departmentId - 수정할 부서의 고유 ID (PK)
 * @param departmentCode - 변경할 부서 코드
 * @param departmentName - 변경할 부서명
 * @param useYn - 변경할 부서 사용 여부 (Y: 사용, N: 미사용)
 * @returns 수정된 부서 정보
 */
export async function updateDepartment(
    departmentId: number,
    departmentCode: string,
    departmentName: string,
    useYn: "Y" | "N"
) {
    return prisma.departments.update({
        // 수정 대상 부서 지정 (WHERE 조건)
        where: {
            department_id: departmentId,
        },

        // 수정할 컬럼 및 값 (SET 절)
        data: {
            department_code: departmentCode,
            department_name: departmentName,
            use_yn: useYn,
            update_dt: new Date(), // 수정 일시 기록
        },
    });
}

/**
 * 부서 정보 삭제
 *
 * 부서 ID(PK)를 기준으로 해당 부서를 삭제합니다.
 *
 * @param departmentId - 삭제할 부서의 고유 ID (PK)
 * @returns 삭제된 부서 정보
 */
export async function deleteDepartment(departmentId: number) {
    return prisma.departments.delete({
        // 삭제 대상 부서 지정 (WHERE 조건)
        where: {
            department_id: departmentId,
        },
    });
}

/**
 * 사원 관리용 부서 참조 목록 조회
 *
 * - 사원 등록 및 수정 시 소속 부서 선택에 사용
 * - 부서 관리용 전체 조회와 분리
 * - 업무에 필요한 최소 데이터만 반환
 *
 * @returns 부서 참조 목록
 */
export async function getDepartmentReferences() {
    return prisma.departments.findMany({
        select: {
            department_id: true,
            department_code: true,
            department_name: true,
            use_yn: true,
        },

        orderBy: {
            department_id: "asc",
        },
    });
}