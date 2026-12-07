import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileBackAction } from '@mobile/model/MobileBackAction';
import { MobileTab } from '@mobile/model/MobileTab';

/** 뒤로 버튼 판단에 쓰는 셸 상태 */
export interface MobileBackContext {
  isHiking: boolean;
  hikingOverlay: HikingOverlay;
  activeTab: MobileTab;
  hasSelectedPlan: boolean;
}

/**
 * Android 하드웨어 뒤로 버튼 (docs/MobileSpec.md 12.6): 산행 중에는 앱을 끝내지 않는다.
 * 산행 화면 → 열린 창 닫기 / "산행 종료" 확인, 설정 탭 → 계획 탭, 계획 상세 → 목록, 목록 → 앱 종료.
 */
export const resolveMobileBackAction = ({
  isHiking,
  hikingOverlay,
  activeTab,
  hasSelectedPlan,
}: MobileBackContext): MobileBackAction => {
  if (isHiking) {
    return hikingOverlay === HikingOverlay.NONE
      ? MobileBackAction.CONFIRM_END_HIKE
      : MobileBackAction.CLOSE_HIKING_OVERLAY;
  }

  if (activeTab !== MobileTab.PLANS) {
    return MobileBackAction.SHOW_PLANS_TAB;
  }

  if (hasSelectedPlan) {
    return MobileBackAction.CLOSE_PLAN;
  }

  return MobileBackAction.EXIT_APP;
};
