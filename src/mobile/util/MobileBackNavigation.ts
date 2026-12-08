import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileBackAction } from '@mobile/model/MobileBackAction';
import { MobileTab } from '@mobile/model/MobileTab';

/** 뒤로 버튼 판단에 쓰는 셸 상태 */
export interface MobileBackContext {
  hikingOverlay: HikingOverlay;
  activeTab: MobileTab;
  hasSelectedPlan: boolean;
}

/**
 * Android 하드웨어 뒤로 버튼 (docs/MobileSpec.md 14.2): 계획 상세의 시트 → 닫기, 설정 탭 → 계획 탭,
 * 계획 상세 → 목록, 목록 → 앱 종료. 종료 확인은 없다.
 */
export const resolveMobileBackAction = ({
  hikingOverlay,
  activeTab,
  hasSelectedPlan,
}: MobileBackContext): MobileBackAction => {
  if (activeTab !== MobileTab.PLANS) {
    return MobileBackAction.SHOW_PLANS_TAB;
  }

  if (!hasSelectedPlan) {
    return MobileBackAction.EXIT_APP;
  }

  if (hikingOverlay !== HikingOverlay.NONE) {
    return MobileBackAction.CLOSE_HIKING_OVERLAY;
  }

  return MobileBackAction.CLOSE_PLAN;
};
