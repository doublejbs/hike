import type { KeyboardEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { signOutAccount } from '@renderer/cloud/AccountService';
import { useAccountStore } from '@renderer/state/AccountStore';

const DEFAULT_ACCOUNT_LABEL = '계정';

/** 타이틀바 계정 메뉴: 열기·닫기(Esc·바깥 클릭)·키보드 이동·로그아웃 */
export const useAccountMenuState = () => {
  const user = useAccountStore((state) => state.user);
  const [isOpen, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const label = user?.displayName ?? user?.email ?? DEFAULT_ACCOUNT_LABEL;
  const initial = label.trim().charAt(0).toUpperCase() || '?';

  const closeMenu = (shouldFocusTrigger: boolean) => {
    setOpen(false);

    if (shouldFocusTrigger) {
      triggerRef.current?.focus();
    }
  };

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    firstItemRef.current?.focus();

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
    if (event.key === 'Tab') {
      closeMenu(false);
    } else if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      // 항목이 하나뿐이라 어느 방향이든 첫 항목에 머문다
      event.preventDefault();
      firstItemRef.current?.focus();
    }
  };

  const handleSignOut = () => {
    closeMenu(false);
    void signOutAccount();
  };

  return {
    isOpen,
    label,
    initial,
    email: user?.email ?? null,
    displayName: user?.displayName ?? null,
    containerRef,
    triggerRef,
    firstItemRef,
    handleToggle,
    handleTriggerKeyDown,
    handleMenuKeyDown,
    handleSignOut,
  };
};
