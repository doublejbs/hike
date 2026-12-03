import type { RoutePlan } from '@shared/model/RoutePlan';
import { LoadState } from '@renderer/model/LoadState';
import { deletePlan, loadPlan, refreshPlans } from '@renderer/service/PlanService';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { EmptyStateView } from '@renderer/ui/common/EmptyStateView';
import { SkeletonRowsView } from '@renderer/ui/common/SkeletonRowsView';
import { SavedPlanRowView } from './SavedPlanRowView';

export const SavedPlansView = () => {
  const plans = usePlanStore((state) => state.plans);
  const listState = usePlanStore((state) => state.listState);
  const currentPlanId = useRouteStore((state) => state.planId);

  const handleLoad = (plan: RoutePlan) => {
    void loadPlan(plan);
  };

  const handleDelete = (planId: string) => {
    void deletePlan(planId);
  };

  const handleRetry = () => {
    void refreshPlans();
  };

  if (listState === LoadState.LOADING && plans.length === 0) {
    return <SkeletonRowsView rows={3} />;
  }

  // 읽지 못한 목록을 "저장된 계획 없음"으로 보이지 않게 오류와 다시 시도를 보여 준다
  if (listState === LoadState.ERROR) {
    return (
      <div role="alert">
        <EmptyStateView
          title="계획 목록을 불러오지 못했습니다"
          hint={
            <button type="button" className="btn btn--sm" onClick={handleRetry}>
              다시 시도
            </button>
          }
        />
      </div>
    );
  }

  if (plans.length === 0) {
    return <EmptyStateView title="저장된 계획이 없습니다" hint="경로를 만든 뒤 상단의 저장(⌘S)을 누르세요." />;
  }

  return (
    <ul className="list">
      {plans.map((plan) => (
        <SavedPlanRowView
          key={plan.id}
          plan={plan}
          isCurrent={plan.id === currentPlanId}
          onLoad={handleLoad}
          onDelete={handleDelete}
        />
      ))}
    </ul>
  );
};
