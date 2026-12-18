"use client";

import Button from "@/components/common/Button";
import Checkbox from "@/components/common/Checkbox";
import EmptyState from "@/components/common/EmptyState";

import {
    useEffect,
    useRef,
    useState,
    type FormEvent,
} from "react";

import {
    ChevronUp,
    ChevronDown,
    X,
} from "lucide-react";

import {
    MAX_FAVORITE_MENUS,
    FAVORITE_MENU_MESSAGES,
} from "@/features/favorite-menus/policy";

import type {
    FavoriteMenuItem,
    FavoriteMenuOption,
} from "@/features/favorite-menus/types";

import {
    useWorkspaceTabStatus,
} from "@/features/workspace/hooks/useWorkspaceTabStatus";

interface FavoriteMenuSettingsModalProps {
    availableMenus: readonly FavoriteMenuOption[];
    favorites: readonly FavoriteMenuItem[];
    onClose: () => void;
    onSave: (menuIds: number[]) => Promise<void>;
}

/**
 * 사용자별 빠른 메뉴 설정 모달
 */
export default function FavoriteMenuSettingsModal({
    availableMenus,
    favorites,
    onClose,
    onSave,
}: FavoriteMenuSettingsModalProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const savingRef = useRef(false);

    const [draftIds, setDraftIds] = useState(
        () => favorites.map(menu => menu.menuId),
    );
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [confirmDiscard, setConfirmDiscard] = useState(false);

    const menuMap = new Map(
        availableMenus.map(menu => [menu.menuId, menu]),
    );

    // 권한이 변경된 경우 접근 가능한 메뉴만 표시
    const selectedIds = draftIds.filter(id => menuMap.has(id));
    const selectedMenus = selectedIds.flatMap(id => {
        const menu = menuMap.get(id);
        return menu ? [menu] : [];
    });
    const selectedSet = new Set(selectedIds);
    const isDirty = JSON.stringify(selectedIds) !== JSON.stringify(
        favorites.map(menu => menu.menuId),
    );
    const disabled = saving || confirmDiscard;

    useWorkspaceTabStatus({
        isDirty,
        isSaving: saving,
    });

    useEffect(() => {
        const dialog = dialogRef.current;

        if (!dialog) {
            return;
        }

        if (!dialog.open) {
            dialog.showModal();
        }

        return () => {
            if (dialog.open) {
                dialog.close();
            }
        };
    }, []);

    function toggleMenu(menuId: number, checked: boolean) {
        if (disabled) {
            return;
        }

        if (
            checked &&
            !selectedSet.has(menuId) &&
            selectedIds.length < MAX_FAVORITE_MENUS
        ) {
            setDraftIds([...selectedIds, menuId]);
        } else if (!checked) {
            setDraftIds(selectedIds.filter(id => id !== menuId));
        }

        setError("");
    }

    function moveMenu(index: number, offset: number) {
        const target = index + offset;

        if (
            disabled ||
            index < 0 ||
            index >= selectedIds.length ||
            target < 0 ||
            target >= selectedIds.length
        ) {
            return;
        }

        const next = [...selectedIds];
        [next[index], next[target]] = [next[target], next[index]];
        setDraftIds(next);
        setError("");
    }

    function requestClose() {
        if (savingRef.current) {
            return;
        }

        if (isDirty) {
            setConfirmDiscard(true);
            return;
        }

        onClose();
    }

    async function handleSave(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (savingRef.current || confirmDiscard || !isDirty) {
            return;
        }

        savingRef.current = true;
        setSaving(true);
        setError("");

        try {
            await onSave(selectedIds);
            onClose();
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : FAVORITE_MENU_MESSAGES.SAVE_FAILED,
            );
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }

    return (
        <dialog
            ref={dialogRef}
            className="favorite-settings-dialog"
            aria-labelledby="favorite-settings-title"
            onCancel={event => {
                event.preventDefault();

                if (confirmDiscard) {
                    setConfirmDiscard(false);
                } else {
                    requestClose();
                }
            }}
        >
            <form onSubmit={handleSave}>
                <header className="favorite-settings-header">
                    <h2 id="favorite-settings-title">
                        빠른 메뉴 설정
                    </h2>

                    <Button
                        type="button"
                        variant="icon"
                        disabled={saving}
                        onClick={requestClose}
                        aria-label="닫기"
                    >
                        <X size={20} />
                    </Button>
                </header>

                <div className="favorite-settings-body">
                    <div className="favorite-settings-columns">
                        <section className="favorite-settings-section">
                            <h3>사용 가능 메뉴</h3>

                            <div className="favorite-settings-list">
                                {availableMenus.length === 0 && (
                                    <EmptyState message="등록 가능한 메뉴가 없습니다." />
                                )}

                                {availableMenus.map(menu => (
                                    <label
                                        key={menu.menuId}
                                        className="favorite-option"
                                    >
                                        <Checkbox
                                            checked={selectedSet.has(menu.menuId)}
                                            disabled={
                                                disabled ||
                                                (!selectedSet.has(menu.menuId) &&
                                                    selectedIds.length >= MAX_FAVORITE_MENUS)
                                            }
                                            onChange={event =>
                                                toggleMenu(
                                                    menu.menuId,
                                                    event.target.checked,
                                                )
                                            }
                                        />
                                        <span>{menu.menuName}</span>
                                    </label>
                                ))}
                            </div>
                        </section>

                        <section className="favorite-settings-section">
                            <h3>
                                선택한 메뉴
                                <span className="favorite-count">
                                    {selectedIds.length} / {MAX_FAVORITE_MENUS}
                                </span>
                            </h3>

                            <div className="favorite-settings-list">
                                {selectedMenus.length === 0 && (
                                    <EmptyState message="선택한 메뉴가 없습니다." />
                                )}

                                {selectedMenus.map((menu, index) => (
                                    <div
                                        key={menu.menuId}
                                        className="favorite-selected-item"
                                    >
                                        <span className="favorite-selected-name">
                                            {menu.menuName}
                                        </span>

                                        <div className="favorite-order-actions">
                                            <Button
                                                type="button"
                                                variant="icon"
                                                aria-label={menu.menuName + " 위로 이동"}
                                                disabled={disabled || index === 0}
                                                onClick={() => moveMenu(index, -1)}
                                            >
                                                <ChevronUp size={16} />
                                            </Button>

                                            <Button
                                                type="button"
                                                variant="icon"
                                                aria-label={menu.menuName + " 아래로 이동"}
                                                disabled={
                                                    disabled ||
                                                    index === selectedMenus.length - 1
                                                }
                                                onClick={() => moveMenu(index, 1)}
                                            >
                                                <ChevronDown size={16} />
                                            </Button>

                                            <Button
                                                type="button"
                                                variant="icon"
                                                aria-label={menu.menuName + " 제거"}
                                                disabled={disabled}
                                                onClick={() =>
                                                    toggleMenu(menu.menuId, false)
                                                }
                                            >
                                                <X size={16} />
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    </div>

                    {error && (
                        <p className="favorite-error" role="alert">
                            {error}
                        </p>
                    )}

                    {confirmDiscard && (
                        <p className="favorite-confirm" role="alert">
                            변경 내용을 저장하지 않고 종료하시겠습니까?
                        </p>
                    )}
                </div>

                <footer className="favorite-settings-footer">
                    {confirmDiscard ? (
                        <>
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setConfirmDiscard(false)}
                            >
                                계속 편집
                            </Button>

                            <Button
                                type="button"
                                variant="danger-solid"
                                onClick={onClose}
                            >
                                종료
                            </Button>
                        </>
                    ) : (
                        <>
                            <Button
                                type="button"
                                variant="secondary"
                                disabled={saving}
                                onClick={requestClose}
                            >
                                취소
                            </Button>

                            <Button
                                type="submit"
                                variant="primary"
                                disabled={saving || !isDirty}
                                loading={saving}
                                loadingText="저장 중..."
                            >
                                저장
                            </Button>
                        </>
                    )}
                </footer>
            </form>
        </dialog>
    );
}
