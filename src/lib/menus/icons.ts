import { createElement } from "react";
import {
    House,
    Building2,
    Users,
    UserRound,
    UserRoundCog,
    ShieldCheck,
    Folder,
    FolderTree,
    Settings,
    Menu,
    LayoutDashboard,
    ClipboardList,
    CalendarDays,
    FileText,
    ChartColumn,
    BriefcaseBusiness,
    Wallet,
    Package,
    Database,
    KeyRound,
    type LucideIcon,
    type LucideProps,
} from "lucide-react";

/** 사용 가능한 메뉴 아이콘 목록 */
export const MENU_ICONS: Record<string, LucideIcon> = {
    House,
    Building2,
    Users,
    UserRound,
    UserRoundCog,
    ShieldCheck,
    Folder,
    FolderTree,
    Settings,
    Menu,
    LayoutDashboard,
    ClipboardList,
    CalendarDays,
    FileText,
    ChartColumn,
    BriefcaseBusiness,
    Wallet,
    Package,
    Database,
    KeyRound,
};

/** 메뉴 아이콘 선택 목록 */
export const MENU_ICON_OPTIONS = Object.keys(MENU_ICONS);

/** 등록 가능한 메뉴 아이콘 여부 확인 */
export function isValidMenuIcon(
    iconName: string | null,
): boolean {
    return (
        iconName === null ||
        Object.prototype.hasOwnProperty.call(MENU_ICONS, iconName)
    );
}

/** 등록된 아이콘을 조회하며, 등록되지 않은 경우 Folder를 사용한다. */
export function getMenuIcon(iconName: string | null): LucideIcon {
    if (iconName && isValidMenuIcon(iconName)) {
        return MENU_ICONS[iconName];
    }

    return Folder;
}

/** 메뉴 아이콘 이름과 기존 Lucide 아이콘 속성을 전달받는다. */
export interface MenuIconProps extends LucideProps {
    iconName: string | null;
}

/**
 * 공통 메뉴 아이콘 표시 컴포넌트.
 *
 * 호출 화면에서 아이콘 컴포넌트를 동적으로 선언하는 대신
 * 모듈에 등록된 기존 아이콘으로 React 요소를 생성한다.
 * 아이콘 크기, 색상, CSS 클래스 및 접근성 속성은 그대로 전달한다.
 */
export function MenuIcon({ iconName, ...props }: MenuIconProps) {
    return createElement(getMenuIcon(iconName), props);
}
