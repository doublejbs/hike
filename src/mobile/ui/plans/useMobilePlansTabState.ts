import { useMemo } from 'react';
import { refreshPlans } from '@renderer/service/PlanService';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';
import { MobilePlanListStatus } from '@mobile/model/MobilePlanListStatus';
import { useOnlineStatus } from '@mobile/ui/shell/useOnlineStatus';
import { useVisibleOfflinePacks } from '@mobile/ui/shell/useVisibleOfflinePacks';
import { describeOfflinePlanListNotice, resolvePlanListStatus } from '@mobile/util/MobilePlanListState';
import { summarizePlanForList } from '@mobile/util/MobilePlanSummary';

/**
 * 계획 탭: 계정 계획 목록(PlanStore)·화면 상태·행 문구·다시 시도, 비로그인이면 로그인 (F12-A).
 * 오프라인이거나 목록 읽기가 실패했으면 이 계정의 오프라인 팩에 든 계획 목록을 보이고(F32),
 * 온라인 목록에서는 팩이 있는 계획에 "오프라인" 배지를 붙인다
 */
export const useMobilePlansTabState = () => {
  const plans = usePlanStore((state) => state.plans);
  const listState = usePlanStore((state) => state.listState);
  const { isSignedIn, handleOpenLogin } = useLoginPromptState();
  const isOnline = useOnlineStatus();
  const { offlinePlans } = useVisibleOfflinePacks();
  const status = resolvePlanListStatus(listState, plans.length, isSignedIn, {
    isOffline: !isOnline,
    offlinePackCount: offlinePlans.length,
  });
  const isOfflineList = status === MobilePlanListStatus.OFFLINE_PACKS;
  const rows = useMemo(() => {
    const offlinePlanIds = new Set(offlinePlans.map((plan) => plan.id));
    const source = isOfflineList ? offlinePlans : plans;

    return source.map((plan) => ({
      id: plan.id,
      summary: summarizePlanForList(plan),
      hasOfflinePack: offlinePlanIds.has(plan.id),
    }));
  }, [plans, offlinePlans, isOfflineList]);
  const notice = describeOfflinePlanListNotice(status, listState, isOnline);

  const handleRetry = () => {
    void refreshPlans();
  };

  return {
    status,
    rows,
    offlineNotice: notice?.text ?? null,
    canRetryOnline: notice?.canRetry ?? false,
    handleRetry,
    handleOpenLogin,
  };
};
