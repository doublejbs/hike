import { useEffect, useRef, useState } from 'react';
import { refreshPlans } from '@renderer/service/PlanService';
import { usePlanStore } from '@renderer/state/PlanStore';
import { MobileTab } from '@mobile/model/MobileTab';
import { DEFAULT_MOBILE_TAB } from '@mobile/model/MobileTabItem';
import { shouldRefreshPlans } from '@mobile/util/MobilePlanRefresh';

/**
 * 모바일 셸: 선택한 탭과 열어 둔 계획 상세(로컬 상태).
 * 마운트되면(로그인 직후·계정 전환) 데스크탑 셸과 같이 계정의 계획 목록을 불러온다.
 * 이후 앱이 다시 앞으로 오거나(visibilitychange) 계획 탭을 누르면 다시 불러온다 — 마지막으로 불러온 뒤 30초가 지났을 때만.
 * 구독 상태는 로그인 세션을 열 때 AccountController가 읽는다 (데스크탑과 같다).
 */
export const useMobileShellState = () => {
  const [activeTab, setActiveTab] = useState<MobileTab>(DEFAULT_MOBILE_TAB);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  // 마지막으로 계획 목록을 불러온 시각 (ms). 아직 불러오지 않았으면 null
  const lastRefreshRef = useRef<number | null>(null);
  // 다시 읽은 목록에 없는 계획(다른 기기에서 삭제)이면 목록으로 돌아간다
  const selectedPlan = usePlanStore((state) =>
    selectedPlanId === null ? null : (state.plans.find((plan) => plan.id === selectedPlanId) ?? null),
  );

  /** 마지막 읽기로부터 30초가 지났을 때만 계획 목록을 다시 읽는다 */
  const refreshPlansIfStale = () => {
    const nowMs = Date.now();

    if (shouldRefreshPlans(lastRefreshRef.current, nowMs)) {
      lastRefreshRef.current = nowMs;
      void refreshPlans();
    }
  };

  useEffect(() => {
    refreshPlansIfStale();
  }, []);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshPlansIfStale();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  /** 이미 선택한 계획 탭을 다시 누르면 상세에서 목록으로 돌아간다 */
  const handleSelectTab = (tab: MobileTab) => {
    if (tab === activeTab && tab === MobileTab.PLANS) {
      setSelectedPlanId(null);
    }

    if (tab === MobileTab.PLANS) {
      refreshPlansIfStale();
    }

    setActiveTab(tab);
  };

  const handleOpenPlan = (planId: string) => {
    setSelectedPlanId(planId);
  };

  const handleClosePlan = () => {
    setSelectedPlanId(null);
  };

  return { activeTab, selectedPlan, handleSelectTab, handleOpenPlan, handleClosePlan };
};
