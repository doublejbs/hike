import { AccountStatus } from '@renderer/model/AccountStatus';
import { openCurrentPlanShareDialog } from '@renderer/service/PlanShareService';
import { useAccountStore } from '@renderer/state/AccountStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';

/** 경로 탭 "공유" 버튼 (F31): 지금 연 경로가 내 계정에 저장된 계획일 때만 보인다 (공유받은 계획은 planId가 비어 있다) */
export const useRouteShareButtonState = () => {
  const isSignedIn = useAccountStore((state) => state.status === AccountStatus.SIGNED_IN);
  const planId = useRouteStore((state) => state.planId);
  const isSaved = usePlanStore((state) => planId !== null && state.plans.some((plan) => plan.id === planId));

  const handleShare = () => {
    void openCurrentPlanShareDialog();
  };

  return { isShareVisible: isSignedIn && isSaved, handleShare };
};
