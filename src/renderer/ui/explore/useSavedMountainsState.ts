import { useMemo } from 'react';
import type { Mountain } from '@shared/model/Mountain';
import { selectMountain } from '@renderer/service/MountainService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { useRecentStore } from '@renderer/state/RecentStore';

/** 탐색 패널의 즐겨찾기·최근 본 산 섹션 */
export const useSavedMountainsState = () => {
  const favorites = useFavoriteStore((state) => state.favorites);
  const recentEntries = useRecentStore((state) => state.entries);
  const recentMountains = useMemo(() => recentEntries.map((entry) => entry.mountain), [recentEntries]);
  const selectedId = useExploreStore((state) => state.mountain?.id ?? null);

  const handleSelectMountain = (mountain: Mountain) => {
    void selectMountain(mountain);
  };

  return { favorites, recentMountains, selectedId, handleSelectMountain };
};
