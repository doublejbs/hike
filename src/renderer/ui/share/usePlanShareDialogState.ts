import type { FocusEvent, MouseEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { buildPlanShareUrl } from '@shared/share/PlanShareLink';
import { LoadState } from '@renderer/model/LoadState';
import type { ClipboardWriter } from '@renderer/service/PlanShareService';
import {
  closePlanShareDialog,
  copyPlanShareLink,
  loadPlanShareStatus,
  rotatePlanShareEditLink,
  setPlanShareEditEnabled,
  setPlanShareViewEnabled,
} from '@renderer/service/PlanShareService';
import { usePlanShareStore } from '@renderer/state/PlanShareStore';
import { useDialogFocus } from '@renderer/ui/billing/useDialogFocus';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import {
  PLAN_SHARE_NO_SITE_MESSAGE,
  PLAN_SHARE_NOTICE,
  PLAN_SHARE_ROTATE_CONFIRM_MESSAGE,
  formatEditorCount,
} from '@renderer/util/PlanShareDisplay';

/** 클립보드 쓰기 (쓸 수 없으면 null) */
const readClipboardWriter = (): ClipboardWriter | null => {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;

  return clipboard ? async (text) => clipboard.writeText(text) : null;
};

/**
 * 공유 링크 창 (F31): 보기 링크·수정 링크 토글·주소·복사, 편집자 수, 수정 링크 새로 만들기(확인 단계).
 * Plus가 잠겼으면 켜기를 막고(잠금 안내), 켜져 있는 링크 끄기만 할 수 있다. 포커스는 대화상자 안에 가두고 Esc로 닫는다.
 */
export const usePlanShareDialogState = () => {
  const target = usePlanShareStore((state) => state.dialogTarget);
  const status = usePlanShareStore((state) => state.dialogStatus);
  const loadState = usePlanShareStore((state) => state.dialogLoadState);
  const isUpdating = usePlanShareStore((state) => state.isDialogUpdating);
  const { isAvailable } = usePaidFeature(PaidFeature.PLAN_SHARE);
  const [isConfirmingRotate, setConfirmingRotate] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const isOpen = target !== null;

  useEffect(() => {
    if (!isOpen) {
      setConfirmingRotate(false);
    }
  }, [isOpen]);

  const handleClose = () => {
    closePlanShareDialog();
  };

  useDialogFocus(isOpen, dialogRef, closeRef, handleClose, true);

  const baseUrl = isOpen ? window.hike.getPlanShareBaseUrl() : null;
  const viewUrl = status?.viewToken ? buildPlanShareUrl(baseUrl, status.viewToken) : null;
  const editUrl = status?.editToken ? buildPlanShareUrl(baseUrl, status.editToken) : null;
  const isViewEnabled = status?.viewToken != null;
  const isEditEnabled = status?.editToken != null;
  const isReady = loadState === LoadState.READY && status !== null;

  const handleToggleView = () => {
    void setPlanShareViewEnabled(!isViewEnabled);
  };

  const handleToggleEdit = () => {
    setConfirmingRotate(false);
    void setPlanShareEditEnabled(!isEditEnabled);
  };

  const handleCopyView = () => {
    if (viewUrl) {
      void copyPlanShareLink(viewUrl, readClipboardWriter());
    }
  };

  const handleCopyEdit = () => {
    if (editUrl) {
      void copyPlanShareLink(editUrl, readClipboardWriter());
    }
  };

  const handleRotate = () => {
    if (!isConfirmingRotate) {
      setConfirmingRotate(true);

      return;
    }

    setConfirmingRotate(false);
    void rotatePlanShareEditLink();
  };

  const handleCancelRotate = () => {
    setConfirmingRotate(false);
  };

  const handleRetry = () => {
    void loadPlanShareStatus();
  };

  /** 주소 칸에 들어가면 전체를 골라 직접 복사하기 쉽게 한다 */
  const handleFocusUrl = (event: FocusEvent<HTMLInputElement>) => {
    event.currentTarget.select();
  };

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      handleClose();
    }
  };

  return {
    isOpen,
    planName: target?.planName ?? '',
    isLoading: loadState === LoadState.LOADING,
    isLoadFailed: loadState === LoadState.ERROR,
    isReady,
    isUpdating,
    isLocked: !isAvailable,
    /** 잠겼으면 꺼진 링크는 켤 수 없다 (켜진 링크 끄기는 된다) */
    canToggleView: isReady && !isUpdating && (isAvailable || isViewEnabled),
    canToggleEdit: isReady && !isUpdating && (isAvailable || isEditEnabled),
    canRotate: isReady && !isUpdating && isAvailable && isEditEnabled,
    isViewEnabled,
    isEditEnabled,
    viewUrl,
    editUrl,
    editorCountText: formatEditorCount(status?.editorCount ?? 0),
    siteMessage: isReady && baseUrl === null ? PLAN_SHARE_NO_SITE_MESSAGE : null,
    notice: PLAN_SHARE_NOTICE,
    isConfirmingRotate,
    rotateConfirmMessage: PLAN_SHARE_ROTATE_CONFIRM_MESSAGE,
    dialogRef,
    closeRef,
    handleClose,
    handleToggleView,
    handleToggleEdit,
    handleCopyView,
    handleCopyEdit,
    handleRotate,
    handleCancelRotate,
    handleRetry,
    handleFocusUrl,
    handleBackdropMouseDown,
  };
};
