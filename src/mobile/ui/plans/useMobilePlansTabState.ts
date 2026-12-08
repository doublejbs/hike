import { useMemo } from 'react';
import { refreshPlans } from '@renderer/service/PlanService';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';
import { resolvePlanListStatus } from '@mobile/util/MobilePlanListState';
import { summarizePlanForList } from '@mobile/util/MobilePlanSummary';

/** 계획 탭: 계정 계획 목록(PlanStore)·화면 상태·행 문구·다시 시도, 비로그인이면 로그인 (F12-A) */
export const useMobilePlansTabState = () => {
  const plans = usePlanStore((state) => state.plans);
  const listState = usePlanStore((state) => state.listState);
  const { isSignedIn, handleOpenLogin } = useLoginPromptState();
  const status = resolvePlanListStatus(listState, plans.length, isSignedIn);
  const rows = useMemo(
    () => plans.map((plan) => ({ id: plan.id, summary: summarizePlanForList(plan) })),
    [plans],
  );

  const handleRetry = () => {
    void refreshPlans();
  };

  return { status, rows, handleRetry, handleOpenLogin };
};
