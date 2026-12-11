import type { KeyboardEvent } from 'react';
import { openAccountDeleteDialog } from '@renderer/cloud/AccountDeleteService';
import { useEffect, useRef, useState } from 'react';
import { signOutAccount } from '@renderer/cloud/AccountService';
import { openSubscriptionDialog } from '@renderer/cloud/SubscriptionService';
import { useAccountStore } from '@renderer/state/AccountStore';
import { selectEntitlement, useSubscriptionStore } from '@renderer/state/SubscriptionStore';

const DEFAULT_ACCOUNT_LABEL = '계정';
/** 메뉴 항목 수 (구독 관리, 로그아웃) */
const MENU_ITEM_COUNT = 3;

/** 타이틀바 계정 메뉴: 열기·닫기(Esc·바깥 클릭)·키보드 이동(↑↓·Home·End)·구독 관리·로그아웃 */
export const useAccountMenuState = () => {
  const user = useAccountStore((state) => state.user);
  const isSubscriber = useSubscriptionStore((state) => selectEntitlement(state).isSubscriber);
  const [isOpen, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const label = user?.displayName ?? user?.email ?? DEFAULT_ACCOUNT_LABEL;
  const initial = label.trim().charAt(0).toUpperCase() || '?';

  const closeMenu = (shouldFocusTrigger: boolean) => {
    setOpen(false);

    if (shouldFocusTrigger) {
      triggerRef.current?.focus();
    }
  };

  const focusItem = (index: number) => {
    itemRefs.current[((index % MENU_ITEM_COUNT) + MENU_ITEM_COUNT) % MENU_ITEM_COUNT]?.focus();
  };

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    itemRefs.current[0]?.focus();

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    setOpen((open) => !open);
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = itemRefs.current.findIndex((item) => item === document.activeElement);

    if (event.key === 'Tab') {
      closeMenu(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusItem(currentIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusItem(currentIndex < 0 ? MENU_ITEM_COUNT - 1 : currentIndex - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusItem(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusItem(MENU_ITEM_COUNT - 1);
    }
  };

  /** 구독 화면이 닫히면 포커스가 계정 메뉴 버튼으로 돌아오도록 먼저 버튼에 포커스를 둔다 */
  const handleOpenSubscription = () => {
    closeMenu(true);
    openSubscriptionDialog();
  };

  const handleSignOut = () => {
    closeMenu(false);
    void signOutAccount();
  };

  /** 계정 삭제 확인 창 (F35) — 닫히면 포커스가 계정 메뉴 버튼으로 돌아오게 */
  const handleOpenAccountDelete = () => {
    closeMenu(true);
    openAccountDeleteDialog();
  };

  const setItemRef = (index: number) => (element: HTMLButtonElement | null) => {
    itemRefs.current[index] = element;
  };

  return {
    isOpen,
    label,
    initial,
    isSubscriber,
    email: user?.email ?? null,
    displayName: user?.displayName ?? null,
    containerRef,
    triggerRef,
    setItemRef,
    handleToggle,
    handleTriggerKeyDown,
    handleMenuKeyDown,
    handleOpenSubscription,
    handleSignOut,
    handleOpenAccountDelete,
  };
};
