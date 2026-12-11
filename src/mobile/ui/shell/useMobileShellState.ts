import { useEffect, useMemo, useRef, useState } from 'react';
import { App } from '@capacitor/app';
import { dismissLoginDialog } from '@renderer/cloud/AccountService';
import { onGuestSignIn } from '@renderer/cloud/GuestSignIn';
import { refreshPlans } from '@renderer/service/PlanService';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { useAccountStore } from '@renderer/state/AccountStore';
import { hasOpenFieldReportLayer, useFieldReportStore } from '@renderer/state/FieldReportStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { createHikingDeviceAdapter } from '@mobile/HikingDeviceAdapter';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileBackAction } from '@mobile/model/MobileBackAction';
import { MobileTab } from '@mobile/model/MobileTab';
import { startOfflinePackRuntime } from '@mobile/offline/OfflinePackRuntime';
import { resolveMobileBackAction } from '@mobile/util/MobileBackNavigation';
import { shouldRefreshPlans } from '@mobile/util/MobilePlanRefresh';
import {
  INITIAL_SHELL_NAVIGATION,
  closeHikingOverlay,
  closeMissingPlanDetail,
  closePlanDetail,
  openHikingOverlay,
  openPlanDetail,
  selectShellTab,
} from '@mobile/util/MobileShellNavigation';
import { useMobileBackButton } from './useMobileBackButton';
import { useVisibleOfflinePacks } from './useVisibleOfflinePacks';

/**
 * 모바일 셸: 선택한 탭과 열어 둔 계획 상세(현재 위치 화면), 상세 위의 시트(로컬 상태 — MobileShellNavigation).
 * 마운트되면(앱 시작·로그아웃·계정 전환) 데스크탑 셸과 같이 계정의 계획 목록을 불러온다 (비로그인 → 로그인 알림에도 다시 불러온다).
 * 이후 앱이 다시 앞으로 오거나(visibilitychange) 계획 탭을 누르면 다시 불러온다 — 마지막으로 불러온 뒤 30초가 지났을 때만.
 * 상세는 목록에서 찾은 최신 계획을 쓴다 — 다시 읽어 바뀌면 셸이 상세를 다시 마운트하고, 목록에서 사라지면 목록으로 돌아간다.
 * Android 뒤로 버튼: 로그인 창 → 닫기, 현장 제보 창(십자선·작성·제보 시트) → 닫기, 시트 → 닫기, 계획 상세 → 목록, 설정 → 계획 탭, 목록 → 앱 종료 (docs/MobileSpec.md 14.2).
 * 구독 상태는 로그인 세션을 열 때 AccountController가 읽는다 (데스크탑과 같다).
 * 오프라인 팩(F32): 셸이 처음 그려질 때(지도를 만들기 전) 로컬 우선 지도 프로토콜을 등록하고, 로그인 계정이 바뀌면 보일 팩을 다시 정한다.
 * 상세는 목록에 없는 계획이면 이 계정의 오프라인 팩에 든 복사본을 쓴다(오프라인·목록 읽기 실패·세션 만료).
 */
export const useMobileShellState = () => {
  const [navigation, setNavigation] = useState(INITIAL_SHELL_NAVIGATION);
  const { activeTab, selectedPlanId, hikingOverlay } = navigation;
  // 계획 상세가 쓰는 기기 기능 (Capacitor 플러그인) — 셸마다 한 번 만든다
  const [hikingPorts] = useState(createHikingDeviceAdapter);
  // 비로그인 인기 코스 미리 보기 (계획 목록과 따로 둔다 — 로그인하면 닫는다)
  const [selectedCourse, setSelectedCourse] = useState<FeaturedCourse | null>(null);
  // 오프라인 팩 프로토콜·서비스 (한 번만 시작 — 지도를 만들기 전에 등록되도록 렌더 중에 시작한다)
  const [offlinePacks] = useState(startOfflinePackRuntime);
  const userId = useAccountStore((state) => state.user?.id ?? null);
  const { offlinePlans } = useVisibleOfflinePacks();
  // 마지막으로 계획 목록을 불러온 시각 (ms). 아직 불러오지 않았으면 null
  const lastRefreshRef = useRef<number | null>(null);
  const plans = usePlanStore((state) => state.plans);
  const isLoginDialogOpen = useAccountStore((state) => state.isLoginDialogOpen);
  const isFieldReportOpen = useFieldReportStore(hasOpenFieldReportLayer);
  // 계정 목록이 먼저, 없으면 오프라인 팩의 계획 복사본
  const openablePlans = useMemo(() => {
    const accountPlanIds = new Set(plans.map((plan) => plan.id));

    return [...plans, ...offlinePlans.filter((plan) => !accountPlanIds.has(plan.id))];
  }, [plans, offlinePlans]);
  const selectedPlan =
    selectedPlanId === null ? null : (openablePlans.find((plan) => plan.id === selectedPlanId) ?? null);

  // 다시 읽은 목록(+ 오프라인 팩)에 없는 계획(다른 기기에서 삭제)이면 상세를 닫고 목록으로 돌아간다
  useEffect(() => {
    setNavigation((state) => closeMissingPlanDetail(state, openablePlans));
  }, [openablePlans]);

  // 로그인 계정이 바뀌면(셸 마운트·비로그인 → 로그인) 보일 오프라인 팩을 다시 정한다 — 다른 계정의 팩은 지운다
  useEffect(() => {
    void offlinePacks.setSignedInUser(userId);
  }, [offlinePacks, userId]);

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

    // 비로그인 → 로그인은 셸을 다시 마운트하지 않으므로 그때 계획 목록을 다시 불러온다 (F12-A)
    return onGuestSignIn(() => {
      setSelectedCourse(null);
      lastRefreshRef.current = Date.now();
      void refreshPlans();
    });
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

  /** 탭을 바꾸면 상세가 닫힌다 (상세에서는 탭 바가 숨으므로 뒤로 버튼으로 계획 탭에 올 때) */
  const handleSelectTab = (tab: MobileTab) => {
    if (tab === MobileTab.PLANS) {
      refreshPlansIfStale();
    }

    setNavigation((state) => selectShellTab(state, tab));
  };

  const handleOpenPlan = (planId: string) => {
    setNavigation((state) => openPlanDetail(state, planId));
  };

  const handleClosePlan = () => {
    setNavigation(closePlanDetail);
  };

  const handleOpenCourse = (course: FeaturedCourse) => {
    trackEvent(AnalyticsEvent.COURSE_OPEN, { courseId: course.id });
    setSelectedCourse(course);
  };

  const handleCloseCourse = () => {
    setSelectedCourse(null);
  };

  const handleSignIn = () => {
    useAccountStore.getState().openLoginDialog();
  };

  const handleOpenThresholdSheet = () => {
    setNavigation((state) => openHikingOverlay(state, HikingOverlay.THRESHOLD_SHEET));
  };

  const handleOpenOfflinePackSheet = () => {
    setNavigation((state) => openHikingOverlay(state, HikingOverlay.OFFLINE_PACK_SHEET));
  };

  const handleCloseHikingOverlay = () => {
    setNavigation(closeHikingOverlay);
  };

  const handleBackButton = () => {
    const action = resolveMobileBackAction({
      isLoginDialogOpen,
      hikingOverlay,
      isFieldReportOpen,
      activeTab,
      hasSelectedPlan: selectedPlan !== null,
    });

    if (action === MobileBackAction.CLOSE_LOGIN_DIALOG) {
      dismissLoginDialog();

      return;
    }

    // 코스 미리 보기는 목록으로 돌아간다
    if (selectedCourse !== null) {
      handleCloseCourse();

      return;
    }

    if (action === MobileBackAction.CLOSE_FIELD_REPORT) {
      useFieldReportStore.getState().closeTopLayer();

      return;
    }

    if (action === MobileBackAction.CLOSE_HIKING_OVERLAY) {
      handleCloseHikingOverlay();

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
    selectedCourse,
    hikingOverlay,
    hikingPorts,
    handleSelectTab,
    handleOpenPlan,
    handleClosePlan,
    handleOpenCourse,
    handleCloseCourse,
    handleSignIn,
    handleOpenThresholdSheet,
    handleOpenOfflinePackSheet,
    handleCloseHikingOverlay,
  };
};
