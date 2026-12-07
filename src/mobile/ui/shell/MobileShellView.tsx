import { ToastStackView } from '@renderer/ui/common/ToastStackView';
import { MobileTab } from '@mobile/model/MobileTab';
import { MobilePlanDetailView } from '@mobile/ui/plans/MobilePlanDetailView';
import { MobilePlansTabView } from '@mobile/ui/plans/MobilePlansTabView';
import { MobileSettingsTabView } from '@mobile/ui/settings/MobileSettingsTabView';
import { MobileTabBarView } from './MobileTabBarView';
import { useMobileShellState } from './useMobileShellState';

/** 모바일 본 화면: 탭 내용(계획 목록·계획 상세·설정) + 하단 탭 + 토스트 (로그인한 뒤에만 마운트) */
export const MobileShellView = () => {
  const { activeTab, selectedPlan, handleSelectTab, handleOpenPlan, handleClosePlan } = useMobileShellState();

  const renderContent = () => {
    if (activeTab === MobileTab.SETTINGS) {
      return <MobileSettingsTabView />;
    }

    if (selectedPlan) {
      return <MobilePlanDetailView plan={selectedPlan} onBack={handleClosePlan} />;
    }

    return <MobilePlansTabView onOpenPlan={handleOpenPlan} />;
  };

  return (
    <div className="m-shell">
      <div className="m-shell__content">{renderContent()}</div>
      <MobileTabBarView activeTab={activeTab} onSelectTab={handleSelectTab} />
      <ToastStackView />
    </div>
  );
};
