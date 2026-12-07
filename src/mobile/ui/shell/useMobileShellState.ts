import { useEffect, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { refreshPlans } from '@renderer/service/PlanService';
import { usePlanStore } from '@renderer/state/PlanStore';
import { createHikingDeviceAdapter } from '@mobile/HikingDeviceAdapter';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileBackAction } from '@mobile/model/MobileBackAction';
import { MobileTab } from '@mobile/model/MobileTab';
import { DEFAULT_MOBILE_TAB } from '@mobile/model/MobileTabItem';
import { resolveMobileBackAction } from '@mobile/util/MobileBackNavigation';
import { shouldRefreshPlans } from '@mobile/util/MobilePlanRefresh';
import { useMobileBackButton } from './useMobileBackButton';

/**
 * 모바일 셸: 선택한 탭과 열어 둔 계획 상세, 산행 화면(로컬 상태).
 * 마운트되면(로그인 직후·계정 전환) 데스크탑 셸과 같이 계정의 계획 목록을 불러온다.
 * 이후 앱이 다시 앞으로 오거나(visibilitychange) 계획 탭을 누르면 다시 불러온다 — 마지막으로 불러온 뒤 30초가 지났을 때만.
 * 산행 중에는 시작할 때의 계획을 그대로 쓴다(목록을 다시 읽어도 산행이 끊기지 않게). 종료하면 그 계획 상세로 돌아간다.
 * Android 뒤로 버튼: 산행 화면 → 종료 확인, 계획 상세 → 목록, 설정 → 계획 탭, 목록 → 앱 종료 (docs/MobileSpec.md 12.6).
 * 구독 상태는 로그인 세션을 열 때 AccountController가 읽는다 (데스크탑과 같다).
 */
export const useMobileShellState = () => {
  const [activeTab, setActiveTab] = useState<MobileTab>(DEFAULT_MOBILE_TAB);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [hikingPlan, setHikingPlan] = useState<RoutePlan | null>(null);
  const [hikingOverlay, setHikingOverlay] = useState(HikingOverlay.NONE);
  // 산행 화면이 쓰는 기기 기능 (Capacitor 플러그인) — 셸마다 한 번 만든다
  const [hikingPorts] = useState(createHikingDeviceAdapter);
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

  const handleStartHike = () => {
    if (selectedPlan === null) {
      return;
    }

    setHikingOverlay(HikingOverlay.NONE);
    setHikingPlan(selectedPlan);
  };

  const handleRequestEndHike = () => {
    setHikingOverlay(HikingOverlay.END_CONFIRM);
  };

  const handleOpenThresholdSheet = () => {
    setHikingOverlay(HikingOverlay.THRESHOLD_SHEET);
  };

  const handleCloseHikingOverlay = () => {
    setHikingOverlay(HikingOverlay.NONE);
  };

  const handleConfirmEndHike = () => {
    setHikingOverlay(HikingOverlay.NONE);
    setHikingPlan(null);
  };

  const handleBackButton = () => {
    const action = resolveMobileBackAction({
      isHiking: hikingPlan !== null,
      hikingOverlay,
      activeTab,
      hasSelectedPlan: selectedPlan !== null,
    });

    if (action === MobileBackAction.CLOSE_HIKING_OVERLAY) {
      handleCloseHikingOverlay();

      return;
    }

    if (action === MobileBackAction.CONFIRM_END_HIKE) {
      handleRequestEndHike();

      return;
    }

    if (action === MobileBackAction.SHOW_PLANS_TAB) {
      handleSelectTab(MobileTab.PLANS);

      return;
    }

    if (action === MobileBackAction.CLOSE_PLAN) {
      handleClosePlan();

      return;
    }

    // Capacitor 안내대로 첫 화면에서는 앱을 끝낸다 (리스너가 있으면 기본 동작이 꺼지므로 직접 부른다)
    void App.exitApp();
  };

  useMobileBackButton(handleBackButton);

  return {
    activeTab,
    selectedPlan,
    hikingPlan,
    hikingOverlay,
    hikingPorts,
    handleSelectTab,
    handleOpenPlan,
    handleClosePlan,
    handleStartHike,
    handleRequestEndHike,
    handleOpenThresholdSheet,
    handleCloseHikingOverlay,
    handleConfirmEndHike,
  };
};
