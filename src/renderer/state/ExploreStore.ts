import { create } from 'zustand';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import type { Mountain } from '@shared/model/Mountain';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import type { WeatherForecast } from '@shared/model/WeatherForecast';
import type { TrailGraph } from '@shared/domain/route/TrailGraph';
import { LoadState } from '@renderer/model/LoadState';

interface ExploreState {
  mountain: Mountain | null;
  network: TrailNetwork | null;
  graph: TrailGraph | null;
  networkState: LoadState;
  /** 화면 영역 등산로 조회 상태 (F24). networkState와 따로 둔다 — 지도 진행 바를 깜빡이지 않게 */
  viewportTrailState: LoadState;
  weather: WeatherForecast | null;
  weatherState: LoadState;
  query: string;
  searchResults: GeocodeResult[];
  searchState: LoadState;
  setMountain: (mountain: Mountain | null) => void;
  setNetwork: (network: TrailNetwork | null, graph: TrailGraph | null, state: LoadState) => void;
  setNetworkState: (state: LoadState) => void;
  setViewportTrailState: (state: LoadState) => void;
  setWeather: (weather: WeatherForecast | null, state: LoadState) => void;
  setQuery: (query: string) => void;
  setSearch: (results: GeocodeResult[], state: LoadState) => void;
  /** 로그아웃·계정 전환 시 선택한 산과 조회 결과를 비운다 */
  resetExplore: () => void;
}

const INITIAL_EXPLORE = {
  mountain: null,
  network: null,
  graph: null,
  networkState: LoadState.IDLE,
  viewportTrailState: LoadState.IDLE,
  weather: null,
  weatherState: LoadState.IDLE,
  query: '',
  searchResults: [],
  searchState: LoadState.IDLE,
};

export const useExploreStore = create<ExploreState>()((set) => ({
  ...INITIAL_EXPLORE,
  setMountain: (mountain) => set({ mountain }),
  setNetwork: (network, graph, networkState) => set({ network, graph, networkState }),
  setNetworkState: (networkState) => set({ networkState }),
  setViewportTrailState: (viewportTrailState) => set({ viewportTrailState }),
  setWeather: (weather, weatherState) => set({ weather, weatherState }),
  setQuery: (query) => set({ query }),
  setSearch: (searchResults, searchState) => set({ searchResults, searchState }),
  resetExplore: () => set(INITIAL_EXPLORE),
}));

type ExploreSnapshot = Pick<ExploreState, 'mountain' | 'graph' | 'networkState' | 'viewportTrailState'>;

/**
 * 경로 작성 가능 여부: 산을 골랐고 등산로 그래프가 있을 때만 (F24 — 화면 영역 등산로만으로는 경로 작성에 들어가지 않는다)
 */
export const selectCanEditRoute = (state: ExploreSnapshot): boolean =>
  state.mountain !== null && (state.graph?.nodes.size ?? 0) > 0;

/**
 * 경로 작성 시작 버튼 활성 여부: 등산로 그래프 노드가 1개 이상 (산 영역이든 화면 영역이든 — F26).
 * 산을 고르지 않았으면 setEditing(true)가 산을 자동으로 고른다
 */
export const selectCanStartRoute = (state: ExploreSnapshot): boolean => (state.graph?.nodes.size ?? 0) > 0;

/** 상태 바 OSM 표시: 산 영역 조회가 없으면(IDLE) 화면 영역 조회 상태를 보여 준다 (F24) */
export const selectTrailSourceState = (state: ExploreSnapshot): LoadState =>
  state.networkState === LoadState.IDLE ? state.viewportTrailState : state.networkState;
