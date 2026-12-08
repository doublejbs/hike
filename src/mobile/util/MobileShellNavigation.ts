import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileTab } from '@mobile/model/MobileTab';
import { DEFAULT_MOBILE_TAB } from '@mobile/model/MobileTabItem';

/** 셸 화면 상태: 선택한 탭, 열어 둔 계획 상세(id), 상세 위에 떠 있는 창 */
export interface ShellNavigationState {
  activeTab: MobileTab;
  selectedPlanId: string | null;
  hikingOverlay: HikingOverlay;
}

export const INITIAL_SHELL_NAVIGATION: ShellNavigationState = {
  activeTab: DEFAULT_MOBILE_TAB,
  selectedPlanId: null,
  hikingOverlay: HikingOverlay.NONE,
};

/** 계획 상세 열기 (계획 탭에서, 열린 창은 닫는다) */
export const openPlanDetail = (state: ShellNavigationState, planId: string): ShellNavigationState => ({
  ...state,
  activeTab: MobileTab.PLANS,
  selectedPlanId: planId,
  hikingOverlay: HikingOverlay.NONE,
});

/** 계획 상세 닫기 → 목록 */
export const closePlanDetail = (state: ShellNavigationState): ShellNavigationState => ({
  ...state,
  selectedPlanId: null,
  hikingOverlay: HikingOverlay.NONE,
});

/** 탭 바꾸기 — 상세가 열려 있으면 닫는다 (docs/MobileSpec.md 14.1: 다른 탭으로 가면 위치 감시를 끈다) */
export const selectShellTab = (state: ShellNavigationState, tab: MobileTab): ShellNavigationState => ({
  ...closePlanDetail(state),
  activeTab: tab,
});

export const openHikingOverlay = (
  state: ShellNavigationState,
  overlay: HikingOverlay,
): ShellNavigationState => ({
  ...state,
  hikingOverlay: overlay,
});

export const closeHikingOverlay = (state: ShellNavigationState): ShellNavigationState => ({
  ...state,
  hikingOverlay: HikingOverlay.NONE,
});

/**
 * 다시 읽은 목록에 열어 둔 계획이 없으면(다른 기기에서 삭제) 상세를 닫는다 — 나중에 같은 id가 돌아와도 다시 열리지 않게.
 * 바꿀 것이 없으면 같은 객체를 돌려준다
 */
export const closeMissingPlanDetail = (
  state: ShellNavigationState,
  plans: readonly { id: string }[],
): ShellNavigationState => {
  const { selectedPlanId } = state;

  if (selectedPlanId === null || plans.some((plan) => plan.id === selectedPlanId)) {
    return state;
  }

  return closePlanDetail(state);
};
