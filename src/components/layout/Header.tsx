/**
 * ERP 공통 상단 헤더
 *
 * 업무 화면 상단에 시스템 정보와 사용자 영역을 표시합니다.
 */
export default function Header() {
    return (
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6">
            {/* 현재 시스템 이름 */}
            <div className="text-lg font-semibold text-slate-800">
                ERP 관리 시스템
            </div>

            {/* 사용자 정보 영역 */}
            <div className="flex items-center gap-3 text-sm text-slate-600">
                <span>관리자</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-700">
                    A
                </div>
            </div>
        </header>
    );
}