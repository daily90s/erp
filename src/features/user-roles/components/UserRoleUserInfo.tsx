import type { UserRoleUser } from "../types";

/**
 * 선택 사용자 정보 컴포넌트 Props
 */
interface UserRoleUserInfoProps {
    user: UserRoleUser | null;
}

/**
 * 선택 사용자 정보 컴포넌트
 *
 * - 사번
 * - 사원명
 * - 로그인 아이디
 * - 소속부서
 *
 * 선택된 사용자가 없는 경우 "-" 표시
 */
export default function UserRoleUserInfo({
                                             user,
                                         }: UserRoleUserInfoProps) {

    return (
        <section className="shrink-0 rounded-lg border border-slate-300 bg-white p-5">

            <h2 className="text-lg font-semibold">
                선택 사용자 정보
            </h2>

            {/* 선택 사용자 정보 표시 영역 */}
            <div className="mt-5 grid grid-cols-4 divide-x divide-slate-200">

                {/* 사번 */}
                <div className="min-w-0 pr-4">

                    <div className="text-sm text-slate-600">
                        사번
                    </div>

                    <div className="mt-2 break-words font-semibold">
                        {user?.employees.employee_number ?? "-"}
                    </div>

                </div>

                {/* 사원명 */}
                <div className="min-w-0 px-4">

                    <div className="text-sm text-slate-600">
                        사원명
                    </div>

                    <div className="mt-2 break-words font-semibold">
                        {user?.employees.employee_name ?? "-"}
                    </div>

                </div>

                {/* 로그인 아이디 */}
                <div className="min-w-0 px-4">

                    <div className="text-sm text-slate-600">
                        로그인 아이디
                    </div>

                    <div className="mt-2 break-words font-semibold">
                        {user?.login_id ?? "-"}
                    </div>

                </div>

                {/* 소속부서 */}
                <div className="min-w-0 pl-4">

                    <div className="text-sm text-slate-600">
                        소속부서
                    </div>

                    <div className="mt-2 break-words font-semibold">
                        {
                            user?.employees.departments
                                ?.department_name ?? "-"
                        }
                    </div>

                </div>

            </div>

        </section>
    );
}
