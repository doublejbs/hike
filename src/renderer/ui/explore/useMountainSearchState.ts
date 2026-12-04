import type { ChangeEvent, KeyboardEvent } from 'react';
import { useMemo } from 'react';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import type { Mountain } from '@shared/model/Mountain';
import { searchMountains } from '@shared/domain/mountain/MountainCatalog';
import { limitMountainList, MOUNTAIN_LIST_RENDER_LIMIT } from '@shared/domain/mountain/MountainListLimit';
import { MOUNTAINS } from '@renderer/data/Mountains';
import { searchPlaces, selectGeocodeResult, selectMountain } from '@renderer/service/MountainService';
import { useExploreStore } from '@renderer/state/ExploreStore';

/** 산 검색: 입력하는 대로 목록 필터(앞 MOUNTAIN_LIST_RENDER_LIMIT개만 그린다), Enter로 지명 검색 */
export const useMountainSearchState = () => {
  const query = useExploreStore((state) => state.query);
  const setQuery = useExploreStore((state) => state.setQuery);
  const searchResults = useExploreStore((state) => state.searchResults);
  const searchState = useExploreStore((state) => state.searchState);
  const selectedId = useExploreStore((state) => state.mountain?.id ?? null);
  const { visible: mountains, hiddenCount } = useMemo(
    () => limitMountainList(searchMountains(MOUNTAINS, query), MOUNTAIN_LIST_RENDER_LIMIT),
    [query],
  );

  const handleQueryChange = (event: ChangeEvent<HTMLInputElement>) => {
    setQuery(event.target.value);
  };

  const handleQueryKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void searchPlaces(query);
    } else if (event.key === 'Escape') {
      setQuery('');
      useExploreStore.getState().setSearch([], searchState);
    }
  };

  const handleSelectMountain = (mountain: Mountain) => {
    void selectMountain(mountain);
  };

  const handleSelectResult = (result: GeocodeResult) => {
    void selectGeocodeResult(result);
  };

  return {
    query,
    mountains,
    hiddenCount,
    searchResults,
    searchState,
    selectedId,
    handleQueryChange,
    handleQueryKeyDown,
    handleSelectMountain,
    handleSelectResult,
  };
};
