import type { PaidFeature } from '@shared/billing/PaidFeature';
import { loadSubscription, openSubscriptionDialog } from '@renderer/cloud/SubscriptionService';
import { selectCanUseFeature, useSubscriptionStore } from '@renderer/state/SubscriptionStore';

/**
 * 유료 기능 잠금 여부 (boolean 셀렉터 — 값이 바뀔 때만 다시 그린다).
 * 판정 시각은 스토어의 clockMs이며 혜택이 끝나는 시각에 SubscriptionService가 맞춘다. 미로드·읽기 실패는 잠금이다.
 * (기능을 시작하는 순간의 검사는 SubscriptionService.ensureFeatureAvailable이 실제 지금 시각으로 다시 한다)
 */
export const usePaidFeature = (feature: PaidFeature) => {
  const isAvailable = useSubscriptionStore(selectCanUseFeature(feature));
  const loadState = useSubscriptionStore((state) => state.loadState);

  const handleOpenSubscription = () => {
    openSubscriptionDialog();
  };

  const handleRetry = () => {
    void loadSubscription();
  };

  return {
    isAvailable,
    loadState,
    handleOpenSubscription,
    handleRetry,
  };
};
