import { useMemo } from 'react';
import { useOfflinePackStore } from '@mobile/state/OfflinePackStore';
import { listOfflinePackPlans, selectVisibleOfflinePacks } from '@mobile/util/OfflinePackIndex';

/**
 * 지금 계정(로그인 계정, 없으면 마지막으로 알려진 계정)에 보이는 오프라인 팩과 그 계획 복사본 (docs/MobileSpec.md 17.7).
 * 다른 계정의 팩은 보이지 않는다
 */
export const useVisibleOfflinePacks = () => {
  const entries = useOfflinePackStore((state) => state.entries);
  const ownerUserId = useOfflinePackStore((state) => state.ownerUserId);
  const visiblePacks = useMemo(() => selectVisibleOfflinePacks(entries, ownerUserId), [entries, ownerUserId]);
  const offlinePlans = useMemo(() => listOfflinePackPlans(visiblePacks), [visiblePacks]);

  return { visiblePacks, offlinePlans };
};
