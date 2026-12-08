import { create } from 'zustand';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import { LoadState } from '@renderer/model/LoadState';

/**
 * 지도 위 지명 검색 (F1-B). 산 탐색 검색(ExploreStore.query)과 별개이며 개인 데이터가 아니라
 * 로그아웃·사용자 데이터 초기화와 무관하다.
 */
interface MapSearchState {
  query: string;
  results: GeocodeResult[];
  searchState: LoadState;
  isListOpen: boolean;
  /** 키보드로 가리킨 결과 (-1: 없음) */
  activeIndex: number;
  /** 지도에 임시 표시 중인 위치 */
  selectedPlace: GeocodeResult | null;
  /** 입력이 바뀌면 이전 결과 목록은 닫는다 (검색은 Enter로만) */
  setQuery: (query: string) => void;
  startSearch: () => void;
  setResults: (results: GeocodeResult[]) => void;
  setFailed: () => void;
  /** 다른 검색에 밀려 취소됨: 목록을 조용히 닫는다 */
  cancelSearch: () => void;
  setActiveIndex: (index: number) => void;
  openList: () => void;
  closeList: () => void;
  selectPlace: (place: GeocodeResult) => void;
  reset: () => void;
}

const INITIAL_MAP_SEARCH = {
  query: '',
  results: [],
  searchState: LoadState.IDLE,
  isListOpen: false,
  activeIndex: -1,
  selectedPlace: null,
};

export const useMapSearchStore = create<MapSearchState>()((set) => ({
  ...INITIAL_MAP_SEARCH,
  setQuery: (query) => set({ query, isListOpen: false, activeIndex: -1 }),
  startSearch: () => set({ results: [], searchState: LoadState.LOADING, isListOpen: true, activeIndex: -1 }),
  setResults: (results) => set({ results, searchState: LoadState.READY, isListOpen: true, activeIndex: -1 }),
  setFailed: () => set({ results: [], searchState: LoadState.ERROR, isListOpen: false, activeIndex: -1 }),
  cancelSearch: () => set({ results: [], searchState: LoadState.IDLE, isListOpen: false, activeIndex: -1 }),
  setActiveIndex: (activeIndex) => set({ activeIndex }),
  openList: () => set({ isListOpen: true }),
  closeList: () => set({ isListOpen: false, activeIndex: -1 }),
  selectPlace: (place) => set({ selectedPlace: place, query: place.name, isListOpen: false, activeIndex: -1 }),
  reset: () => set(INITIAL_MAP_SEARCH),
}));
