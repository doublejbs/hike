import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const listFocusable = (container: HTMLElement): HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((element) => !element.hidden);

/**
 * 모달 대화상자 포커스: 열리면 대화상자 안(initialFocusRef, 없으면 첫 포커스 대상)으로 옮기고,
 * Tab은 안에서만 돌며, Esc로 닫고(canClose가 false면 닫지 않는다), 닫히면 연 자리(직전 포커스)로 되돌린다.
 * canClose는 ref로 읽어 바뀌어도 포커스를 처음 자리로 다시 옮기지 않는다.
 */
export const useDialogFocus = (
  isOpen: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  initialFocusRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  canClose: boolean,
) => {
  const canCloseRef = useRef(canClose);

  useEffect(() => {
    canCloseRef.current = canClose;
  }, [canClose]);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;

    const initial = initialFocusRef.current;
    // 처음 대상이 막혀 있으면(결제 확정 중 닫기 버튼) 첫 포커스 대상, 없으면 대화상자 자체
    const target =
      initial && !initial.matches(':disabled') ? initial : ((dialog ? listFocusable(dialog)[0] : undefined) ?? dialog);

    target?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();

        if (canCloseRef.current) {
          onClose();
        }

        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) {
        return;
      }

      const focusable = listFocusable(dialogRef.current);
      const first = focusable[0];
      const last = focusable.at(-1);

      if (!first || !last) {
        event.preventDefault();

        return;
      }

      const active = document.activeElement;
      const isOutside = !(active instanceof Node) || !dialogRef.current.contains(active);

      if (event.shiftKey && (active === first || isOutside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || isOutside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);

      // 연 자리가 아직 화면에 있으면 그곳으로 포커스를 돌려준다
      if (opener?.isConnected) {
        opener.focus();
      }
    };
  }, [isOpen, dialogRef, initialFocusRef, onClose]);
};
