import { useMemo, useState } from 'react';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { showToast } from '@renderer/state/ToastStore';
import { getOfflinePackService } from '@mobile/offline/OfflinePackRuntime';
import { useVisibleOfflinePacks } from '@mobile/ui/shell/useVisibleOfflinePacks';
import {
  OFFLINE_PACK_DELETED_MESSAGE,
  OFFLINE_PACK_DELETE_FAILED_MESSAGE,
  describeOfflinePackRow,
  describeOfflinePackTotal,
} from '@mobile/util/OfflinePackDisplay';
import { sumOfflinePackBytes } from '@mobile/util/OfflinePackIndex';

/**
 * 설정 "오프라인 지도" (docs/MobileSpec.md 17.8): 이 계정의 팩 목록(계획 이름·저장일·용량)·전체 용량,
 * 줄마다 "삭제" → 같은 줄에서 한 번 더 확인
 */
export const useMobileOfflinePacksGroupState = () => {
  const { visiblePacks } = useVisibleOfflinePacks();
  const [confirmingPackKey, setConfirmingPackKey] = useState<string | null>(null);
  const [deletingPackKey, setDeletingPackKey] = useState<string | null>(null);
  const rows = useMemo(() => visiblePacks.map(describeOfflinePackRow), [visiblePacks]);
  const totalText = describeOfflinePackTotal(visiblePacks.length, sumOfflinePackBytes(visiblePacks));

  const deletePack = async (packKey: string): Promise<void> => {
    setDeletingPackKey(packKey);

    try {
      await getOfflinePackService().deletePack(packKey);
      showToast(OFFLINE_PACK_DELETED_MESSAGE, ToastLevel.SUCCESS);
    } catch {
      showToast(OFFLINE_PACK_DELETE_FAILED_MESSAGE, ToastLevel.DANGER);
    } finally {
      setDeletingPackKey(null);
      setConfirmingPackKey(null);
    }
  };

  const handleRequestDelete = (packKey: string) => {
    setConfirmingPackKey(packKey);
  };

  const handleCancelDelete = () => {
    setConfirmingPackKey(null);
  };

  const handleConfirmDelete = (packKey: string) => {
    if (deletingPackKey === null) {
      void deletePack(packKey);
    }
  };

  return {
    rows,
    totalText,
    confirmingPackKey,
    deletingPackKey,
    handleRequestDelete,
    handleCancelDelete,
    handleConfirmDelete,
  };
};
