import { ToastStackView } from '@renderer/ui/common/ToastStackView';
import { MobileTab } from '@mobile/model/MobileTab';
import { MobileHikingView } from '@mobile/ui/hiking/MobileHikingView';
import { MobilePlanDetailView } from '@mobile/ui/plans/MobilePlanDetailView';
import { MobilePlansTabView } from '@mobile/ui/plans/MobilePlansTabView';
import { MobileSettingsTabView } from '@mobile/ui/settings/MobileSettingsTabView';
import { MobileTabBarView } from './MobileTabBarView';
import { useMobileShellState } from './useMobileShellState';

/** 모바일 본 화면: 탭 내용(계획 목록·계획 상세·설정) + 하단 탭 + 토스트, 산행 중이면 전체 화면 산행 화면 (로그인한 뒤에만 마운트) */
export const MobileShellView = () => {
  const {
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
  } = useMobileShellState();

  // 산행 화면은 탭 바 없이 전체 화면 (상세 지도는 내려가고 산행 화면이 자기 지도를 만든다)
  if (hikingPlan !== null) {
    return (
      <div className="m-shell">
        <MobileHikingView
          plan={hikingPlan}
          ports={hikingPorts}
          overlay={hikingOverlay}
          onRequestEnd={handleRequestEndHike}
          onOpenThresholdSheet={handleOpenThresholdSheet}
          onCloseOverlay={handleCloseHikingOverlay}
          onConfirmEnd={handleConfirmEndHike}
        />
        <ToastStackView />
      </div>
    );
  }

  const renderContent = () => {
    if (activeTab === MobileTab.SETTINGS) {
      return <MobileSettingsTabView />;
    }

    if (selectedPlan) {
      return (
        <MobilePlanDetailView plan={selectedPlan} onBack={handleClosePlan} onStartHike={handleStartHike} />
      );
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
