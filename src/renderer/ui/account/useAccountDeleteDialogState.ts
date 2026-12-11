import type { MouseEvent } from 'react';
import { useCallback, useRef } from 'react';
import { closeAccountDeleteDialog, confirmAccountDelete } from '@renderer/cloud/AccountDeleteService';
import { useAccountDeleteStore } from '@renderer/state/AccountDeleteStore';
import { useDialogFocus } from '@renderer/ui/billing/useDialogFocus';

/** 계정 삭제 확인 창 (F35): 열리면 취소 버튼에 포커스(실수로 지우지 않게), 삭제 중에는 닫을 수 없다 */
export const useAccountDeleteDialogState = () => {
  const isOpen = useAccountDeleteStore((state) => state.isOpen);
  const isDeleting = useAccountDeleteStore((state) => state.isDeleting);
  const errorMessage = useAccountDeleteStore((state) => state.errorMessage);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  const handleClose = useCallback(() => {
    closeAccountDeleteDialog();
  }, []);

  useDialogFocus(isOpen, dialogRef, cancelButtonRef, handleClose, !isDeleting);

  const handleConfirm = () => {
    void confirmAccountDelete();
  };

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      handleClose();
    }
  };

  return {
    isOpen,
    isDeleting,
    errorMessage,
    dialogRef,
    cancelButtonRef,
    handleClose,
    handleConfirm,
    handleBackdropMouseDown,
  };
};
