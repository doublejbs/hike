import type { ChangeEvent, KeyboardEvent, MouseEvent } from 'react';
import { useEffect, useId, useRef } from 'react';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import { LoadState } from '@renderer/model/LoadState';
import {
  changeMapSearchQuery,
  clearMapSearch,
  searchMapPlaces,
  selectMapPlace,
} from '@renderer/service/MapSearchService';
import { useMapSearchStore } from '@renderer/state/MapSearchStore';
import { getNextOptionIndex } from '@renderer/util/ListboxNavigation';

/**
 * 지도 위 지명 검색창(F1-B): Enter로만 검색, 위·아래 화살표로 결과 이동, Enter로 선택,
 * Esc는 목록 닫기(목록이 없으면 입력 지우기), 바깥 클릭 시 닫기.
 */
export const useMapPlaceSearchState = () => {
  const query = useMapSearchStore((state) => state.query);
  const results = useMapSearchStore((state) => state.results);
  const searchState = useMapSearchStore((state) => state.searchState);
  const isListOpen = useMapSearchStore((state) => state.isListOpen);
  const activeIndex = useMapSearchStore((state) => state.activeIndex);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();

  const getOptionId = (index: number): string => `${listboxId}-option-${index}`;

  const isPopupShown = isListOpen && searchState !== LoadState.IDLE;
  const activeOptionId = isPopupShown && activeIndex >= 0 ? getOptionId(activeIndex) : undefined;
  const hasQuery = query !== '';

  useEffect(() => {
    if (!isListOpen) {
      return undefined;
    }

    // 지도 등 다른 요소가 이벤트 전파를 막아도 닫히도록 캡처 단계에서 듣는다
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        useMapSearchStore.getState().closeList();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [isListOpen]);

  // 가상 등산 시작 등으로 검색창이 사라지면 목록을 닫아, 다시 나타날 때 지난 목록이 열려 있지 않게 한다
  useEffect(
    () => () => {
      useMapSearchStore.getState().closeList();
    },
    [],
  );

  // 키보드로 고른 결과가 목록 밖으로 나가 있으면 보이게 스크롤한다
  useEffect(() => {
    if (!activeOptionId) {
      return undefined;
    }

    document.getElementById(activeOptionId)?.scrollIntoView({ block: 'nearest' });

    return undefined;
  }, [activeOptionId]);

  const handleQueryChange = (event: ChangeEvent<HTMLInputElement>) => {
    changeMapSearchQuery(event.target.value);
  };

  const moveActive = (step: number) => {
    const store = useMapSearchStore.getState();

    if (!store.isListOpen) {
      store.openList();
    }

    store.setActiveIndex(
      getNextOptionIndex(store.isListOpen ? store.activeIndex : -1, store.results.length, step),
    );
  };

  const handleQueryKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // 한글 조합 중의 Enter·화살표는 조합 확정용이므로 무시한다
    if (event.nativeEvent.isComposing) {
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (results.length === 0) {
        return;
      }

      event.preventDefault();
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();

      const active = isListOpen && activeIndex >= 0 ? results[activeIndex] : undefined;

      if (active) {
        selectMapPlace(active);
      } else {
        void searchMapPlaces(query);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();

      if (isListOpen) {
        useMapSearchStore.getState().closeList();
      } else {
        clearMapSearch();
      }
    }
  };

  // 포커스가 검색창을 떠나면(Tab 등) 목록을 닫는다. 결과 클릭은 mousedown 기본 동작을 막아 포커스가 남는다
  const handleQueryBlur = () => {
    useMapSearchStore.getState().closeList();
  };

  const handleOptionMouseDown = (event: MouseEvent<HTMLLIElement>) => {
    event.preventDefault();
  };

  const handleQueryFocus = () => {
    if (results.length > 0) {
      useMapSearchStore.getState().openList();
    }
  };

  const handleClear = () => {
    clearMapSearch();
    inputRef.current?.focus();
  };

  const handleSelectResult = (result: GeocodeResult) => {
    selectMapPlace(result);
  };

  const handleHoverResult = (index: number) => {
    useMapSearchStore.getState().setActiveIndex(index);
  };

  return {
    containerRef,
    inputRef,
    query,
    results,
    searchState,
    isPopupShown,
    hasQuery,
    activeIndex,
    listboxId,
    activeOptionId,
    getOptionId,
    handleQueryChange,
    handleQueryKeyDown,
    handleQueryFocus,
    handleQueryBlur,
    handleOptionMouseDown,
    handleClear,
    handleSelectResult,
    handleHoverResult,
  };
};
