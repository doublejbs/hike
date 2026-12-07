import { useMemo } from 'react';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { summarizePlanDetail } from '@mobile/util/MobilePlanDetail';

/** 계획 상세: 통계 문구 (계획이 바뀔 때만 다시 계산한다)·지도 경로 키 (계획 id + 수정일 — 같으면 지도를 다시 맞추지 않는다) */
export const useMobilePlanDetailState = (plan: RoutePlan) => {
  const summary = useMemo(() => summarizePlanDetail(plan), [plan]);
  const routeKey = `${plan.id}:${plan.updatedAt}`;

  return { summary, routeKey };
};
