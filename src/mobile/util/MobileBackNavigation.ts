import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileBackAction } from '@mobile/model/MobileBackAction';
import { MobileTab } from '@mobile/model/MobileTab';

/** 뒤로 버튼 판단에 쓰는 셸 상태 */
export interface MobileBackContext {
  /** 로그인 창(모달)이 열려 있는지 — 열려 있으면 무엇보다 먼저 닫는다 */
  isLoginDialogOpen: boolean;
  hikingOverlay: HikingOverlay;
  /** 현장 제보 작성 시트·십자선 모드·제보 시트 중 하나가 열려 있는지 (F22) */
  isFieldReportOpen: boolean;
  activeTab: MobileTab;
  hasSelectedPlan: boolean;
}

/**
 * Android 하드웨어 뒤로 버튼 (docs/MobileSpec.md 14.2·16): 로그인 창 → 닫기, 계획 상세의 현장 제보 창(십자선·작성 시트·제보 시트) → 닫기,
 * 계획 상세의 이탈 기준 시트 → 닫기, 설정 탭 → 계획 탭, 계획 상세 → 목록, 목록 → 앱 종료. 종료 확인은 없다.
 */
export const resolveMobileBackAction = ({
  isLoginDialogOpen,
  hikingOverlay,
  isFieldReportOpen,
  activeTab,
  hasSelectedPlan,
}: MobileBackContext): MobileBackAction => {
  if (isLoginDialogOpen) {
    return MobileBackAction.CLOSE_LOGIN_DIALOG;
  }

  if (activeTab !== MobileTab.PLANS) {
    return MobileBackAction.SHOW_PLANS_TAB;
  }

  if (!hasSelectedPlan) {
    return MobileBackAction.EXIT_APP;
  }

  if (isFieldReportOpen) {
    return MobileBackAction.CLOSE_FIELD_REPORT;
  }

  if (hikingOverlay !== HikingOverlay.NONE) {
    return MobileBackAction.CLOSE_HIKING_OVERLAY;
  }

  return MobileBackAction.CLOSE_PLAN;
};
