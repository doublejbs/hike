import { ToastStackView } from '@renderer/ui/common/ToastStackView';
import { MobileTab } from '@mobile/model/MobileTab';
import { MobileCoursePreviewView } from '@mobile/ui/courses/MobileCoursePreviewView';
import { MobilePlanDetailView } from '@mobile/ui/plans/MobilePlanDetailView';
import { MobilePlansTabView } from '@mobile/ui/plans/MobilePlansTabView';
import { MobileSettingsTabView } from '@mobile/ui/settings/MobileSettingsTabView';
import { MobileTabBarView } from './MobileTabBarView';
import { useMobileShellState } from './useMobileShellState';

/**
 * 모바일 본 화면: 탭 내용(계획 목록·설정) + 하단 탭 + 토스트.
 * 계획 상세(현재 위치 화면)는 탭 바 없이 전체 화면 (세션 확인이 끝나면 로그인 여부와 상관없이 마운트)
 */
export const MobileShellView = () => {
  const {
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
  } = useMobileShellState();

  // 비로그인 인기 코스 미리 보기 (가상 등산) — 탭 바 없이 전체 화면
  if (activeTab === MobileTab.PLANS && selectedCourse !== null) {
    return (
      <div className="m-shell">
        <MobileCoursePreviewView
          key={selectedCourse.id}
          course={selectedCourse}
          onBack={handleCloseCourse}
          onSignIn={handleSignIn}
        />
        <ToastStackView />
      </div>
    );
  }

  // 계획 id·수정일이 바뀌면 key가 달라져 상세를 새 계획으로 다시 마운트한다 (진행 상태도 새로 시작 — 14.1)
  if (activeTab === MobileTab.PLANS && selectedPlan !== null) {
    return (
      <div className="m-shell">
        <MobilePlanDetailView
          key={`${selectedPlan.id}:${selectedPlan.updatedAt}`}
          plan={selectedPlan}
          ports={hikingPorts}
          overlay={hikingOverlay}
          onBack={handleClosePlan}
          onOpenThresholdSheet={handleOpenThresholdSheet}
          onOpenOfflinePackSheet={handleOpenOfflinePackSheet}
          onCloseOverlay={handleCloseHikingOverlay}
        />
        <ToastStackView />
      </div>
    );
  }

  return (
    <div className="m-shell">
      <div className="m-shell__content">
        {activeTab === MobileTab.SETTINGS ? (
          <MobileSettingsTabView />
        ) : (
          <MobilePlansTabView onOpenPlan={handleOpenPlan} onOpenCourse={handleOpenCourse} />
        )}
      </div>
      <MobileTabBarView activeTab={activeTab} onSelectTab={handleSelectTab} />
      <ToastStackView />
    </div>
  );
};
