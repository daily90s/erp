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
} from "lucide-react";

/**
 * 사용 가능한 메뉴 아이콘 목록
 */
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

/**
 * 메뉴 아이콘 선택 목록
 */
export const MENU_ICON_OPTIONS =
    Object.keys(MENU_ICONS);

/**
 * 등록 가능한 메뉴 아이콘 여부 확인
 */
export function isValidMenuIcon(
    iconName: string | null
): boolean {
    return (
        iconName === null ||
        Object.prototype.hasOwnProperty.call(
            MENU_ICONS,
            iconName
        )
    );
}

/**
 * 메뉴 아이콘 컴포넌트 반환
 *
 * 등록되지 않은 아이콘은 Folder 사용
 */
export function getMenuIcon(
    iconName: string | null
): LucideIcon {

    if (
        iconName &&
        isValidMenuIcon(iconName)
    ) {
        return MENU_ICONS[iconName];
    }

    return Folder;
}