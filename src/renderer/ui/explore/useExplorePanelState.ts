import { LoadState } from '@renderer/model/LoadState';
import type { PanelSection } from '@renderer/model/PanelSection';
import { refreshPlans } from '@renderer/service/PlanService';
import { useEastWestTrailStore } from '@renderer/state/EastWestTrailStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useUiStore } from '@renderer/state/UiStore';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';

/** 탐색 패널: 섹션 열림, 개수 배지(계획·동서트레일), 계획 목록 새로 고침 */
export const useExplorePanelState = () => {
  const openSections = useUiStore((state) => state.openSections);
  const setSectionOpen = useUiStore((state) => state.setSectionOpen);
  const { isSignedIn } = useLoginPromptState();
  // 목록을 읽지 못했으면 개수 배지를 숨긴다 (0개로 보이지 않게)
  const loadedPlanCount = usePlanStore((state) =>
    state.listState === LoadState.ERROR ? undefined : state.plans.length,
  );
  // 불러오기 전·실패면 개수 배지를 숨긴다 (0개로 보이지 않게)
  const eastWestTrailCount = useEastWestTrailStore((state) =>
    state.loadState === LoadState.READY ? state.sections.length : undefined,
  );

  const handleRefreshPlans = () => {
    void refreshPlans();
  };

  const handleToggleSection = (section: PanelSection) => {
    setSectionOpen(section, !openSections[section]);
  };

  return {
    openSections,
    // 비로그인이면 목록 대신 로그인 안내를 보이므로 개수 배지·새로 고침을 숨긴다
    planCount: isSignedIn ? loadedPlanCount : undefined,
    canRefreshPlans: isSignedIn,
    eastWestTrailCount,
    handleRefreshPlans,
    handleToggleSection,
  };
};
