import type { ChangeEvent, KeyboardEvent } from 'react';
import { useMemo } from 'react';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import type { Mountain } from '@shared/model/Mountain';
import { MOUNTAINS } from '@renderer/data/Mountains';
import { searchPlaces, selectGeocodeResult, selectMountain } from '@renderer/service/MountainService';
import { useExploreStore } from '@renderer/state/ExploreStore';

const matchesQuery = (mountain: Mountain, query: string): boolean => {
  const needle = query.trim().toLowerCase();

  if (!needle) {
    return true;
  }

  return [mountain.name, mountain.nameEn ?? '', mountain.region].some((field) => field.toLowerCase().includes(needle));
};

/** 산 검색: 입력하는 대로 목록 필터, Enter로 지명 검색 */
export const useMountainSearchState = () => {
  const query = useExploreStore((state) => state.query);
  const setQuery = useExploreStore((state) => state.setQuery);
  const searchResults = useExploreStore((state) => state.searchResults);
  const searchState = useExploreStore((state) => state.searchState);
  const selectedId = useExploreStore((state) => state.mountain?.id ?? null);
  const mountains = useMemo(() => MOUNTAINS.filter((mountain) => matchesQuery(mountain, query)), [query]);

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
    searchResults,
    searchState,
    selectedId,
    handleQueryChange,
    handleQueryKeyDown,
    handleSelectMountain,
    handleSelectResult,
  };
};
