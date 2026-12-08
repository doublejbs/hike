import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 시트가 열리면 첫 번째 조작 요소(또는 selector에 맞는 요소)에 포커스를 둔다
 * (화면 읽기 프로그램·키보드 사용자가 시트 안에서 시작하도록)
 */
export const useSheetInitialFocus = <T extends HTMLElement>(isOpen: boolean, selector = FOCUSABLE_SELECTOR) => {
  const sheetRef = useRef<T>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    sheetRef.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [isOpen, selector]);

  return sheetRef;
};
