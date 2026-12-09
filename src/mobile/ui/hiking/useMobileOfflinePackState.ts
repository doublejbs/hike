import { useState } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { useAccountStore } from '@renderer/state/AccountStore';
import { showToast } from '@renderer/state/ToastStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { OfflinePackButtonKind } from '@mobile/model/OfflinePackButtonKind';
import { OfflinePackSheetMode } from '@mobile/model/OfflinePackSheetMode';
import { OfflinePackDownloadError } from '@mobile/offline/OfflinePackDownloader';
import { getOfflinePackService } from '@mobile/offline/OfflinePackRuntime';
import { useOfflinePackStore } from '@mobile/state/OfflinePackStore';
import { useVisibleOfflinePacks } from '@mobile/ui/shell/useVisibleOfflinePacks';
import {
  OFFLINE_PACK_DELETED_MESSAGE,
  OFFLINE_PACK_DELETE_FAILED_MESSAGE,
  OFFLINE_PACK_LOCKED_MESSAGE,
  OFFLINE_PACK_SAVED_MESSAGE,
  OFFLINE_PACK_UNKNOWN_FAILURE_MESSAGE,
  describeDownloadConfirm,
  describeOfflinePackButton,
  describeOfflinePackFailure,
  formatByteSize,
} from '@mobile/util/OfflinePackDisplay';
import { findOfflinePackForPlan } from '@mobile/util/OfflinePackIndex';

/** 받기 결과 알림 (성공·실패 — 취소는 알림 없음) */
const notifyDownloadFailure = (error: unknown): void => {
  const message =
    error instanceof OfflinePackDownloadError
      ? describeOfflinePackFailure(error.kind)
      : OFFLINE_PACK_UNKNOWN_FAILURE_MESSAGE;

  if (message !== null) {
    showToast(message, ToastLevel.WARNING);
  }
};

/**
 * 계획 상세 "오프라인 저장" (docs/MobileSpec.md 17.6): 버튼 상태·시트 단계·받기·취소·다시 받기·삭제.
 * Plus 잠금은 usePaidFeature(OFFLINE_PACK)로 정한다(베타 개방이면 모두에게 열린다) — 잠겼으면 안내 문구만(결제 유도 없음),
 * 비로그인이면 로그인 창. 시트가 열렸는지는 셸이 관리한다(Android 뒤로 버튼이 닫는다)
 */
export const useMobileOfflinePackState = (
  plan: RoutePlan,
  onOpenSheet: () => void,
  onCloseSheet: () => void,
) => {
  const { isAvailable, isChecking, isSignedOut } = usePaidFeature(PaidFeature.OFFLINE_PACK);
  const userId = useAccountStore((state) => state.user?.id ?? null);
  const progress = useOfflinePackStore((state) => state.downloads[plan.id] ?? null);
  const { visiblePacks } = useVisibleOfflinePacks();
  const entry = findOfflinePackForPlan(visiblePacks, plan.id);
  const [sheetMode, setSheetMode] = useState(OfflinePackSheetMode.CONFIRM_DOWNLOAD);
  const [tileCount, setTileCount] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);
  const button = describeOfflinePackButton({ isAvailable, isChecking, entry, progress });

  const startDownload = async (): Promise<void> => {
    if (userId === null) {
      useAccountStore.getState().openLoginDialog();

      return;
    }

    try {
      const manifest = await getOfflinePackService().download(plan, userId);

      if (manifest !== null) {
        showToast(OFFLINE_PACK_SAVED_MESSAGE, ToastLevel.SUCCESS);
      }
    } catch (error) {
      notifyDownloadFailure(error);
    }
  };

  const openSheet = (mode: OfflinePackSheetMode) => {
    setSheetMode(mode);
    onOpenSheet();
  };

  const handlePress = () => {
    if (button.kind === OfflinePackButtonKind.LOCKED) {
      if (isSignedOut) {
        useAccountStore.getState().openLoginDialog();

        return;
      }

      showToast(OFFLINE_PACK_LOCKED_MESSAGE, ToastLevel.INFO);

      return;
    }

    if (button.kind === OfflinePackButtonKind.DOWNLOADING) {
      getOfflinePackService().cancelDownload(plan.id);

      return;
    }

    if (button.kind === OfflinePackButtonKind.RESUME) {
      void startDownload();

      return;
    }

    if (button.kind === OfflinePackButtonKind.SAVED) {
      openSheet(OfflinePackSheetMode.MANAGE);

      return;
    }

    if (button.kind === OfflinePackButtonKind.SAVE) {
      setTileCount(getOfflinePackService().estimate(plan).tileCount);
      openSheet(OfflinePackSheetMode.CONFIRM_DOWNLOAD);
    }
  };

  const handleConfirmDownload = () => {
    onCloseSheet();
    void startDownload();
  };

  /** 저장됨 시트의 "다시 받기" — Plus가 열려 있을 때만 */
  const handleRedownload = () => {
    if (!isAvailable) {
      showToast(OFFLINE_PACK_LOCKED_MESSAGE, ToastLevel.INFO);

      return;
    }

    onCloseSheet();
    void startDownload();
  };

  const handleRequestDelete = () => {
    setSheetMode(OfflinePackSheetMode.CONFIRM_DELETE);
  };

  const handleCancelDelete = () => {
    setSheetMode(OfflinePackSheetMode.MANAGE);
  };

  const deletePack = async (): Promise<void> => {
    if (entry === null || isDeleting) {
      return;
    }

    setIsDeleting(true);

    try {
      await getOfflinePackService().deletePack(entry.packKey);
      showToast(OFFLINE_PACK_DELETED_MESSAGE, ToastLevel.SUCCESS);
      onCloseSheet();
    } catch {
      showToast(OFFLINE_PACK_DELETE_FAILED_MESSAGE, ToastLevel.DANGER);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmDelete = () => {
    void deletePack();
  };

  return {
    button,
    sheet: {
      mode: sheetMode,
      confirmText: describeDownloadConfirm(tileCount),
      sizeText: entry?.manifest ? formatByteSize(entry.manifest.byteSize) : '',
      canRedownload: isAvailable,
      isDeleting,
    },
    handlePress,
    handleConfirmDownload,
    handleRedownload,
    handleRequestDelete,
    handleCancelDelete,
    handleConfirmDelete,
  };
};
