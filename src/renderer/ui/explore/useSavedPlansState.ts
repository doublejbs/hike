import type { RoutePlan } from '@shared/model/RoutePlan';
import { LoadState } from '@renderer/model/LoadState';
import { openPlanShareDialog } from '@renderer/service/PlanShareService';
import { deletePlan, loadPlan, refreshPlans } from '@renderer/service/PlanService';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';

/** 저장된 계획 섹션: 목록·불러오기·삭제·공유 링크(F31)·다시 시도, 비로그인이면 로그인 안내 (F12-A) */
export const useSavedPlansState = () => {
  const plans = usePlanStore((state) => state.plans);
  const listState = usePlanStore((state) => state.listState);
  const currentPlanId = useRouteStore((state) => state.planId);
  const { isSignedIn, handleOpenLogin } = useLoginPromptState();

  const handleLoad = (plan: RoutePlan) => {
    void loadPlan(plan);
  };

  const handleDelete = (planId: string) => {
    void deletePlan(planId);
  };

  const handleShare = (plan: RoutePlan) => {
    void openPlanShareDialog(plan.id, plan.name);
  };

  const handleRetry = () => {
    void refreshPlans();
  };

  return {
    plans,
    currentPlanId,
    isSignedIn,
    isFirstLoading: listState === LoadState.LOADING && plans.length === 0,
    isLoadFailed: listState === LoadState.ERROR,
    handleLoad,
    handleDelete,
    handleShare,
    handleRetry,
    handleOpenLogin,
  };
};
