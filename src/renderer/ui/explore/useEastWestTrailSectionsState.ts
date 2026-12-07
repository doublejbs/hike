import { useEffect } from 'react';
import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import { toEastWestTrailMountainId } from '@shared/domain/eastwesttrail/EastWestTrail';
import { loadEastWestTrail } from '@renderer/service/EastWestTrailLoader';
import { openEastWestTrailSection } from '@renderer/service/PlanService';
import { useEastWestTrailStore } from '@renderer/state/EastWestTrailStore';
import { useExploreStore } from '@renderer/state/ExploreStore';

/** 동서트레일 섹션 목록 상태 — 섹션을 처음 열 때(이 훅이 마운트될 때) 데이터를 지연 로드한다 (F19) */
export const useEastWestTrailSectionsState = () => {
  const sections = useEastWestTrailStore((state) => state.sections);
  const loadState = useEastWestTrailStore((state) => state.loadState);
  const mountainId = useExploreStore((state) => state.mountain?.id ?? null);

  useEffect(() => {
    void loadEastWestTrail();
  }, []);

  const isSelected = (section: EastWestTrailSection): boolean =>
    mountainId === toEastWestTrailMountainId(section.number);

  const handleOpenSection = (section: EastWestTrailSection) => {
    void openEastWestTrailSection(section);
  };

  const handleRetry = () => {
    void loadEastWestTrail();
  };

  return { sections, loadState, isSelected, handleOpenSection, handleRetry };
};
